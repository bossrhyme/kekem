import assert from "node:assert/strict";
import type { Exchange } from "ccxt";
import { evaluate } from "../lib/arb";
import { loadConfig } from "../lib/config";
import { createExecutor } from "../lib/executor";
import type { OrderBook } from "../lib/types";

type Side = "buy" | "sell";
interface FakeOrder {
  id: string;
  side: Side;
  amount: number;
  price: number;
  filled: number;
  status: "open" | "closed" | "canceled";
  maker: boolean;
  polls: number;
}

/** Sahte borsa: maker emirler `makerFill` fonksiyonuna göre dolar, diğer (taker) emirler anında dolar. */
class FakeEx {
  has = { createPostOnlyOrder: true };
  orders: FakeOrder[] = [];
  constructor(
    public name: string,
    public balances: { TRY: number; USDT: number },
    public makerFill: (o: FakeOrder) => number = () => 0,
  ) {}
  amountToPrecision(_s: string, q: number) {
    return String(Math.floor(q * 100) / 100);
  }
  priceToPrecision(_s: string, p: number) {
    return String(p);
  }
  async fetchBalance() {
    return { free: this.balances };
  }
  async createOrder(_s: string, _t: string, side: Side, amount: number, price: number, params: { postOnly?: boolean } = {}) {
    const o: FakeOrder = {
      id: `${this.name}-${this.orders.length + 1}`,
      side,
      amount,
      price,
      filled: params.postOnly ? 0 : amount,
      status: params.postOnly ? "open" : "closed",
      maker: !!params.postOnly,
      polls: 0,
    };
    this.orders.push(o);
    return { id: o.id };
  }
  async fetchOrder(id: string) {
    const o = this.orders.find((x) => x.id === id)!;
    if (o.status === "open") {
      o.polls++;
      o.filled = Math.min(o.amount, this.makerFill(o));
      if (o.filled >= o.amount) o.status = "closed";
    }
    return { id, filled: o.filled, status: o.status };
  }
  async cancelOrder(id: string) {
    const o = this.orders.find((x) => x.id === id)!;
    if (o.status === "open") o.status = "canceled";
  }
}

const books: Record<string, OrderBook> = {
  a: { exchange: "a", bids: [[51.17, 100_000]], asks: [[51.18, 100_000]], timestamp: 0 },
  b: { exchange: "b", bids: [[51.2, 100_000]], asks: [[51.21, 100_000]], timestamp: 0 },
};
const cfg = loadConfig({
  EXCHANGES: "a,b",
  MAKER_FEES: '{"a":0.0001,"b":0.0001}',
  TAKER_FEES: '{"a":0.0001,"b":0.0001}',
  TRADE_SIZES_USDT: "1000000",
  MIN_PROFIT_BINDE: "0",
});

function setup(fillA: (o: FakeOrder) => number, fillB: (o: FakeOrder) => number, extra: Partial<Parameters<typeof createExecutor>[0]> = {}) {
  const exs: Record<string, FakeEx> = {
    a: new FakeEx("a", { TRY: 10_000_000, USDT: 100_000 }, fillA),
    b: new FakeEx("b", { TRY: 10_000_000, USDT: 100_000 }, fillB),
  };
  let clock = 0;
  const events: Array<[string, any]> = [];
  const notes: string[] = [];
  const ex = createExecutor({
    cfg,
    getEx: (id) => exs[id] as unknown as Exchange,
    fetchBook: async (id) => books[id],
    log: (e, d) => events.push([e, d]),
    notify: async (t) => notes.push(t),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    maxUsdt: 1000,
    pollMs: 1000,
    makerTimeoutMs: 5000,
    fillWaitMs: 10,
    ...extra,
  });
  return { ex, exs, events, notes };
}

const done = (events: Array<[string, any]>) => events.find(([e]) => e === "done")![1];

// 1) Limit al + limit sat: iki taraf da ilk kontrolde tamamen doluyor
{
  const { ex, exs, events, notes } = setup((o) => o.amount, (o) => o.amount);
  const o = evaluate(books.a, books.b, 1_000_000, cfg, "maker")!;
  await ex.execute(o);
  assert.equal(exs.a.orders.length, 1);
  assert.equal(exs.b.orders.length, 1);
  assert.deepEqual([exs.a.orders[0].side, exs.a.orders[0].price, exs.a.orders[0].maker], ["buy", 51.17, true]);
  assert.deepEqual([exs.b.orders[0].side, exs.b.orders[0].price, exs.b.orders[0].maker], ["sell", 51.21, true]);
  assert.equal(exs.a.orders[0].amount, 1000); // MAX_TRADE_USDT
  const d = done(events);
  assert.equal(d.bought, 1000);
  assert.equal(d.sold, 1000);
  assert.equal(notes.length, 0);
}

// 2) Limit al + limit sat: alış doluyor, satış hiç dolmuyor → süre dolunca satış iptal, fark B'de piyasa ile satılır
{
  const { ex, exs, events, notes } = setup((o) => o.amount, () => 0);
  const o = evaluate(books.a, books.b, 1_000_000, cfg, "maker")!;
  await ex.execute(o);
  assert.equal(exs.b.orders[0].status, "canceled");
  assert.equal(exs.b.orders.length, 2);
  assert.deepEqual([exs.b.orders[1].side, exs.b.orders[1].maker, exs.b.orders[1].amount], ["sell", false, 1000]);
  const d = done(events);
  assert.equal(d.imbalance, 0);
  assert.equal(notes.length, 0);
}

// 3) Limit al + piyasa sat: alış iki parçada doluyor (%40, sonra %100); her parça B'de piyasa ile satılıyor
{
  const { ex, exs, events } = setup((o) => (o.polls === 1 ? o.amount * 0.4 : o.amount), () => 0);
  const o = evaluate(books.a, books.b, 1_000_000, cfg, "maker_taker")!;
  await ex.execute(o);
  assert.equal(exs.a.orders.length, 1);
  assert.equal(exs.a.orders[0].maker, true);
  const hedges = exs.b.orders.filter((x) => !x.maker);
  assert.deepEqual(hedges.map((x) => [x.side, x.amount]), [["sell", 400], ["sell", 600]]);
  const d = done(events);
  assert.equal(d.bought, 1000);
  assert.equal(d.sold, 1000);
}

// 4) Piyasa al + limit sat: B'de limit sat dolunca A'dan piyasa ile alınıyor
{
  const { ex, exs, events } = setup(() => 0, (o) => o.amount);
  const o = evaluate(books.a, books.b, 1_000_000, cfg, "taker_maker")!;
  await ex.execute(o);
  assert.equal(exs.b.orders[0].maker, true);
  assert.equal(exs.b.orders[0].price, 51.21);
  assert.deepEqual(exs.a.orders.map((x) => [x.side, x.maker, x.amount]), [["buy", false, 1000]]);
  assert.equal(done(events).imbalance, 0);
}

// 5) Limit al + limit sat: hiçbir taraf dolmuyor → ikisi de iptal, ek emir yok
{
  const { ex, exs, events } = setup(() => 0, () => 0);
  await ex.execute(evaluate(books.a, books.b, 1_000_000, cfg, "maker")!);
  assert.equal(exs.a.orders.length + exs.b.orders.length, 2);
  assert.equal(exs.a.orders[0].status, "canceled");
  assert.equal(done(events).bought, 0);
}

// 6) Fiyat karşı tarafa değiyorsa maker emir verilmez
{
  const { ex, exs } = setup(() => 0, () => 0);
  await assert.rejects(ex.placeMaker("a", "buy", 100, 51.18), /karşı tarafa değiyor/);
  assert.equal(exs.a.orders.length, 0);
}

// 7) Bakiye sınırı: B'de 300 USDT varsa en fazla 300 USDT işlem
{
  const { ex, exs } = setup((o) => o.amount, (o) => o.amount);
  exs.b.balances.USDT = 300;
  await ex.execute(evaluate(books.a, books.b, 1_000_000, cfg, "maker")!);
  assert.equal(exs.a.orders[0].amount, 300);
}

console.log("Yürütücü testleri geçti ✔");
