import assert from "node:assert/strict";
import { evaluate, evaluatePairs, findOpportunities, walkBook } from "../lib/arb";
import { loadConfig } from "../lib/config";
import type { OrderBook } from "../lib/types";

const near = (a: number, b: number, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// walkBook
{
  const r = walkBook([[40, 100], [40.1, 100]], 150);
  assert.equal(r.filled, 150);
  near(r.quote, 100 * 40 + 50 * 40.1);
  assert.equal(r.worstPrice, 40.1);
}

const cfg = loadConfig({
  EXCHANGES: "a,b",
  TAKER_FEES: '{"a":0.001,"b":0.002}',
  MAKER_FEES: '{"a":0.0005,"b":0.0004}',
  USDT_WITHDRAW_FEES: '{"a":1}',
  TRY_WITHDRAW_FEES: '{"b":5}',
  TRADE_SIZES_USDT: "100,1000",
});

const A: OrderBook = {
  exchange: "a",
  bids: [[39.9, 1000]],
  asks: [[40.0, 500], [40.05, 500]],
  timestamp: 0,
};
const B: OrderBook = {
  exchange: "b",
  bids: [[40.4, 300], [40.3, 2000]],
  asks: [[40.5, 1000]],
  timestamp: 0,
};

// A'dan 1000 al, B'ye sat
{
  const o = evaluate(A, B, 1000, cfg)!;
  const cost = 500 * 40 + 500 * 40.05; // 40025
  const proceeds = 300 * 40.4 + 700 * 40.3; // 40330
  near(o.grossProfitTry, proceeds - cost);
  near(o.feesTry, cost * 0.001 + proceeds * 0.002);
  near(o.netProfitTry, proceeds - cost - cost * 0.001 - proceeds * 0.002);
  assert.equal(o.transferCostTry, 0); // inventory modu
  assert.equal(o.buyOrderPrice, 40.05);
  assert.equal(o.sellOrderPrice, 40.3);
  near(o.netProfitBinde, (o.netProfitTry / cost) * 1000);
  assert.equal(o.depthLimited, false);
}

// transfer modu: 1 USDT * ortalama satış + 5 TL
{
  const t = { ...cfg, transferMode: "transfer" as const };
  const o = evaluate(A, B, 100, t)!;
  near(o.transferCostTry, 1 * 40.4 + 5);
}

// derinlik sınırı
{
  const o = evaluate(A, B, 5000, cfg)!;
  assert.equal(o.sizeUsdt, 1000); // A'nın asks derinliği 1000
  assert.equal(o.depthLimited, true);
}

// ters yön zarar etmeli, sıralama kârlı olanı başa koymalı
{
  const ops = findOpportunities([A, B], cfg);
  assert.equal(ops.length, 2);
  assert.equal(ops[0].buyOn, "a");
  assert.ok(ops[0].netProfitTry > 0);
  assert.ok(ops[1].netProfitTry < 0);
}

// Limit al + limit sat: A'nın en iyi alışına (39.9) yaz, B'nin en iyi satışına (40.5) yaz; maker komisyonu
{
  const o = evaluate(A, B, 1000, cfg, "maker")!;
  assert.equal(o.buyOrderPrice, 39.9);
  assert.equal(o.sellOrderPrice, 40.5);
  assert.equal(o.sizeUsdt, 1000); // limitte defter derinliği sınırlamaz
  assert.equal(o.buyQueueUsdt, 1000); // A'da 39.9'da önümüzde bekleyen
  assert.equal(o.sellQueueUsdt, 1000);
  const cost = 1000 * 39.9;
  const proceeds = 1000 * 40.5;
  near(o.feesTry, cost * 0.0005 + proceeds * 0.0004);
  near(o.netProfitTry, proceeds - cost - cost * 0.0005 - proceeds * 0.0004);
}

// Limit al + piyasa sat: A'da 39.9 limit (maker), B'de bids üzerinde ilerle (taker)
{
  const o = evaluate(A, B, 1000, cfg, "maker_taker")!;
  const cost = 1000 * 39.9;
  const proceeds = 300 * 40.4 + 700 * 40.3;
  near(o.netProfitTry, proceeds - cost - cost * 0.0005 - proceeds * 0.002);
  assert.equal(o.buyIsMaker, true);
  assert.equal(o.sellIsMaker, false);
}

// Piyasa al + limit sat: A'nın asks'inde ilerle (taker), B'de 40.5 limit (maker); A derinliği 1000 ile sınırlı
{
  const o = evaluate(A, B, 5000, cfg, "taker_maker")!;
  assert.equal(o.sizeUsdt, 1000);
  assert.equal(o.depthLimited, true);
  const cost = 500 * 40 + 500 * 40.05;
  const proceeds = 1000 * 40.5;
  near(o.netProfitTry, proceeds - cost - cost * 0.001 - proceeds * 0.0004);
}

// Konuşmadaki örnek: 1M USDT, 51.17'den limit al, 51.21'den limit sat, taraf başı %0,02 maker → 19.524 TL
{
  const c = loadConfig({ MAKER_FEES: '{"x":0.0002,"y":0.0002}', TRADE_SIZES_USDT: "1000000" });
  const X: OrderBook = { exchange: "x", bids: [[51.17, 5000]], asks: [[51.18, 5000]], timestamp: 0 };
  const Y: OrderBook = { exchange: "y", bids: [[51.2, 5000]], asks: [[51.21, 5000]], timestamp: 0 };
  const o = evaluate(X, Y, 1_000_000, c, "maker")!;
  near(o.grossProfitTry, 40_000, 1e-3);
  near(o.netProfitTry, 19_524, 1e-3);
  near(o.netProfitBinde, (19_524 / 51_170_000) * 1000, 1e-9);
}

// evaluatePairs: her çift için dört yöntem
{
  const pairs = evaluatePairs([A, B], cfg);
  assert.equal(pairs.length, 2);
  for (const p of pairs) assert.deepEqual(Object.keys(p.results).sort(), ["maker", "maker_taker", "taker", "taker_maker"]);
}

// Varsayılanlar: 1M USDT, eşik binde 0,5; eski MIN_PROFIT_PCT binde'ye çevrilir
{
  const d = loadConfig({});
  assert.deepEqual(d.tradeSizesUsdt, [1_000_000]);
  assert.equal(d.refSizeUsdt, 1_000_000);
  assert.equal(d.minProfitBinde, 0.5);
  assert.equal(loadConfig({ MIN_PROFIT_PCT: "0.15" }).minProfitBinde, 1.5);
  assert.equal(loadConfig({ MIN_PROFIT_BINDE: "2", MIN_PROFIT_PCT: "0.15" }).minProfitBinde, 2);
}

// CoinTR adaptörü: önce v2, olmazsa v1
{
  const { fetchCoinTr } = await import("../lib/exchanges/custom");
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  const mock = (handler: (url: string) => Response) =>
    (globalThis.fetch = (async (url: string) => {
      calls.push(String(url));
      return handler(String(url));
    }) as typeof fetch);
  try {
    // v2 çalışıyor (Bitget tarzı cevap)
    mock(() =>
      Response.json({
        code: "00000",
        msg: "success",
        data: { asks: [["42.11", "300"], ["42.10", "100"]], bids: [["42.05", "50"], ["42.08", "20"]], ts: "1" },
      }),
    );
    let b = await fetchCoinTr();
    assert.equal(calls.length, 1);
    assert.ok(calls[0].startsWith("https://api.cointr.com/api/v2/spot/market/orderbook?symbol=USDTTRY"));
    assert.deepEqual(b.asks[0], [42.1, 100]);
    assert.deepEqual(b.bids[0], [42.08, 20]);

    // v2 hata veriyor → v1'e düşüyor
    calls.length = 0;
    mock((url) =>
      url.includes("/api/v2/")
        ? new Response("not found", { status: 404 })
        : Response.json({ code: "0", msg: "", data: { asks: [["42.2", "10"]], bids: [["42.1", "10"]], uTime: 1 } }),
    );
    b = await fetchCoinTr();
    assert.equal(calls.length, 2);
    assert.ok(calls[1].includes("api.cointr.pro/v1/spot/market/depths?instId=USDTTRY"));
    assert.deepEqual(b.asks[0], [42.2, 10]);

    // ikisi de hata → iki sebep de mesajda
    mock(() => new Response("x", { status: 503 }));
    await assert.rejects(fetchCoinTr(), /api\.cointr\.com.*\|.*api\.cointr\.pro/);
  } finally {
    globalThis.fetch = realFetch;
  }
}

console.log("Tüm testler geçti ✔");
