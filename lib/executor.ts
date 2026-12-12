/**
 * Emir yürütücü: seçilen yönteme göre limit/piyasa emirlerini verir, dolumları takip eder,
 * bacaklar arasında kalan farkı kapatır. Borsa erişimi dışarıdan verilir (test edilebilsin diye).
 */
import type { Exchange, Order } from "ccxt";
import { walkBook } from "./arb";
import type { Config } from "./config";
import { STRATEGY_LABELS, type OrderBook, type Opportunity } from "./types";

export const SYMBOL = "USDT/TRY";

export interface ExecutorDeps {
  cfg: Config;
  getEx: (id: string) => Exchange;
  fetchBook: (id: string, depth: number) => Promise<OrderBook>;
  log: (event: string, data: object) => void;
  notify: (text: string) => Promise<unknown>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxUsdt?: number;
  fillWaitMs?: number;
  pollMs?: number;
  makerTimeoutMs?: number;
  minUsdt?: number;
}

export function createExecutor(d: ExecutorDeps) {
  const cfg = d.cfg;
  const log = d.log;
  const notify = d.notify;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = d.now ?? (() => Date.now());
  const MAX_USDT = d.maxUsdt ?? 1000;
  const FILL_WAIT_MS = d.fillWaitMs ?? 1500;
  const POLL_MS = d.pollMs ?? 2000;
  const MAKER_TIMEOUT_MS = d.makerTimeoutMs ?? 60000;
  const MIN_USDT = d.minUsdt ?? 10;
  const getCcxt = d.getEx;
  const fetchCcxtBook = d.fetchBook;

  async function freeBalance(id: string, asset: "TRY" | "USDT"): Promise<number> {
    const bal = await getCcxt(id).fetchBalance();
    return Number((bal.free as unknown as Record<string, number>)[asset] ?? 0);
  }

  const amt = (ex: Exchange, q: number) => Number(ex.amountToPrecision(SYMBOL, q));
  const px = (ex: Exchange, p: number) => Number(ex.priceToPrecision(SYMBOL, p));

  /** Bekleyen (maker) limit emir. Post-only destekleniyorsa kullanılır; desteklenmiyorsa önce defter kontrol edilir. */
  async function placeMaker(id: string, side: "buy" | "sell", qty: number, price: number): Promise<Order> {
    const ex = getCcxt(id);
    const book = await fetchCcxtBook(id, 5);
    const crosses = side === "buy" ? price >= (book.asks[0]?.[0] ?? Infinity) : price <= (book.bids[0]?.[0] ?? 0);
    if (crosses) throw new Error(`${id} ${side} ${price} karşı tarafa değiyor, maker olmaz; emir verilmedi`);
    const params = ex.has.createPostOnlyOrder ? { postOnly: true } : {};
    return ex.createOrder(SYMBOL, "limit", side, amt(ex, qty), px(ex, price), params);
  }

  /** Emrin son durumunu al; açıksa iptal et. Dolan miktarı döndürür. */
  async function closeOrder(id: string, orderId: string | undefined): Promise<number> {
    if (!orderId) return 0;
    const ex = getCcxt(id);
    let o = await ex.fetchOrder(orderId, SYMBOL);
    if (o.status === "open") {
      await ex.cancelOrder(orderId, SYMBOL).catch(() => undefined);
      o = await ex.fetchOrder(orderId, SYMBOL);
    }
    return Number(o.filled ?? 0);
  }

  async function filledOf(id: string, orderId: string | undefined): Promise<{ filled: number; open: boolean }> {
    if (!orderId) return { filled: 0, open: false };
    const o = await getCcxt(id).fetchOrder(orderId, SYMBOL);
    return { filled: Number(o.filled ?? 0), open: o.status === "open" };
  }

  /** Piyasa gibi anında dolum: defterde `qty` kadar ilerleyip ulaşılan fiyata limit yazar, kalanı iptal eder. */
  async function takerFill(id: string, side: "buy" | "sell", qty: number): Promise<number> {
    const ex = getCcxt(id);
    if (qty < MIN_USDT) return 0;
    const book = await fetchCcxtBook(id, 100);
    const w = walkBook(side === "buy" ? book.asks : book.bids, qty);
    if (!(w.filled > 0)) throw new Error(`${id} defteri boş`);
    const o = await ex.createOrder(SYMBOL, "limit", side, amt(ex, w.filled), px(ex, w.worstPrice));
    await sleep(FILL_WAIT_MS);
    const filled = await closeOrder(id, o.id);
    log("taker_fill", { exchange: id, side, requested: qty, filled, price: w.worstPrice });
    return filled;
  }

  /** Fırsatın şu anki bakiyelerle yapılabilecek miktarı. */
  async function sizeFor(o: Opportunity): Promise<number> {
    const [tryFree, usdtFree] = await Promise.all([freeBalance(o.buyOn, "TRY"), freeBalance(o.sellOn, "USDT")]);
    const q = Math.min(o.sizeUsdt, MAX_USDT, tryFree / (o.buyOrderPrice * (1 + o.buyFeeRate)), usdtFree);
    if (q < MIN_USDT) log("skip_balance", { buyOn: o.buyOn, sellOn: o.sellOn, tryFree, usdtFree });
    return q;
  }

  /** Kalan miktar için diğer bacağın hâlâ kârlı olup olmadığı (binde). */
  async function stillProfitable(o: Opportunity, remaining: number): Promise<boolean> {
    if (remaining < MIN_USDT) return true;
    if (o.strategy === "maker_taker") {
      const b = await fetchCcxtBook(o.sellOn, 100);
      const w = walkBook(b.bids, remaining);
      const sell = (w.quote / w.filled) * (1 - o.sellFeeRate);
      return ((sell - o.buyOrderPrice * (1 + o.buyFeeRate)) / o.buyOrderPrice) * 1000 >= cfg.minProfitBinde;
    }
    const a = await fetchCcxtBook(o.buyOn, 100);
    const w = walkBook(a.asks, remaining);
    const buy = (w.quote / w.filled) * (1 + o.buyFeeRate);
    return ((o.sellOrderPrice * (1 - o.sellFeeRate) - buy) / buy) * 1000 >= cfg.minProfitBinde;
  }

  async function runTaker(o: Opportunity, q: number) {
    const [b, s] = await Promise.allSettled([takerFill(o.buyOn, "buy", q), takerFill(o.sellOn, "sell", q)]);
    const bought = b.status === "fulfilled" ? b.value : 0;
    const sold = s.status === "fulfilled" ? s.value : 0;
    await finish(o, bought, sold);
  }

  async function runMaker(o: Opportunity, q: number) {
    const [b, s] = await Promise.allSettled([
      placeMaker(o.buyOn, "buy", q, o.buyOrderPrice),
      placeMaker(o.sellOn, "sell", q, o.sellOrderPrice),
    ]);
    const buyId = b.status === "fulfilled" ? b.value.id : undefined;
    const sellId = s.status === "fulfilled" ? s.value.id : undefined;
    log("maker_placed", {
      buy: buyId ?? String((b as PromiseRejectedResult).reason),
      sell: sellId ?? String((s as PromiseRejectedResult).reason),
      qty: q,
      buyPrice: o.buyOrderPrice,
      sellPrice: o.sellOrderPrice,
    });

    const until = now() + MAKER_TIMEOUT_MS;
    while (now() < until) {
      await sleep(POLL_MS);
      const [fb, fs] = await Promise.all([filledOf(o.buyOn, buyId), filledOf(o.sellOn, sellId)]);
      log("maker_progress", { bought: fb.filled, sold: fs.filled });
      if (!fb.open && !fs.open) break;
    }
    const [bought, sold] = await Promise.all([closeOrder(o.buyOn, buyId), closeOrder(o.sellOn, sellId)]);
    await finish(o, bought, sold, true);
  }

  /** maker_taker / taker_maker: tek bacak limitte bekler, dolan her parça diğer borsada piyasa ile kapatılır. */
  async function runHybrid(o: Opportunity, q: number) {
    const makerOnBuy = o.strategy === "maker_taker";
    const makerEx = makerOnBuy ? o.buyOn : o.sellOn;
    const hedgeEx = makerOnBuy ? o.sellOn : o.buyOn;
    const hedgeSide = makerOnBuy ? "sell" : "buy";
    const order = await placeMaker(makerEx, makerOnBuy ? "buy" : "sell", q, makerOnBuy ? o.buyOrderPrice : o.sellOrderPrice);
    log("maker_placed", { exchange: makerEx, id: order.id, qty: q, price: makerOnBuy ? o.buyOrderPrice : o.sellOrderPrice });

    let hedged = 0;
    let filled = 0;
    const until = now() + MAKER_TIMEOUT_MS;
    while (now() < until) {
      await sleep(POLL_MS);
      const st = await filledOf(makerEx, order.id);
      filled = st.filled;
      if (filled - hedged >= MIN_USDT) hedged += await takerFill(hedgeEx, hedgeSide, filled - hedged);
      if (!st.open) break;
      if (!(await stillProfitable(o, q - filled))) {
        log("not_profitable_anymore", { filled, hedged });
        break;
      }
    }
    filled = await closeOrder(makerEx, order.id);
    if (filled - hedged >= MIN_USDT) hedged += await takerFill(hedgeEx, hedgeSide, filled - hedged);
    await finish(o, makerOnBuy ? filled : hedged, makerOnBuy ? hedged : filled);
  }

  /** İki bacak eşit dolmadıysa geride kalan bacağı piyasa emriyle tamamla, sonucu logla. */
  async function finish(o: Opportunity, bought: number, sold: number, completeLagging = false) {
    let b = bought;
    let s = sold;
    if (completeLagging) {
      if (b - s >= MIN_USDT) s += await takerFill(o.sellOn, "sell", b - s).catch(() => 0);
      else if (s - b >= MIN_USDT) b += await takerFill(o.buyOn, "buy", s - b).catch(() => 0);
    }
    const imbalance = b - s;
    log("done", { buyOn: o.buyOn, sellOn: o.sellOn, bought: b, sold: s, imbalance });
    if (Math.abs(imbalance) >= MIN_USDT) {
      await notify(
        `⚠️ Bacak dengesizliği (${STRATEGY_LABELS[o.strategy]}): ${o.buyOn} alınan ${b}, ${o.sellOn} satılan ${s}. Elle kontrol edin.`,
      );
    }
  }

  async function execute(o: Opportunity) {
    const q = await sizeFor(o);
    if (q < MIN_USDT) return;
    if (o.strategy === "taker") return runTaker(o, q);
    if (o.strategy === "maker") return runMaker(o, q);
    return runHybrid(o, q);
  }

  return { execute, sizeFor, takerFill, placeMaker };
}
