import type { Config } from "./config";
import { STRATEGIES, type Level, type OrderBook, type Opportunity, type PairResult, type Strategy } from "./types";

export interface WalkResult {
  filled: number; // USDT
  quote: number; // TRY
  worstPrice: number;
}

/** Emir defterinde `qty` USDT kadar ilerler (asks: alım, bids: satım). */
export function walkBook(levels: Level[], qty: number): WalkResult {
  let remaining = qty;
  let quote = 0;
  let worstPrice = levels[0]?.[0] ?? NaN;
  for (const [price, size] of levels) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, size);
    quote += take * price;
    remaining -= take;
    worstPrice = price;
  }
  return { filled: qty - Math.max(remaining, 0), quote, worstPrice };
}

export function bookDepth(levels: Level[]): number {
  return levels.reduce((s, [, q]) => s + q, 0);
}

interface Leg {
  qty: number; // ulaşılabilen miktar
  avg: number; // ortalama fiyat
  orderPrice: number;
  maker: boolean;
  queue?: number;
}

/** Alış bacağı: maker ise A'nın en iyi alış fiyatına limit yaz; taker ise A'nın satış tarafında ilerle. */
function buyLeg(book: OrderBook, size: number, maker: boolean): Leg | null {
  if (maker) {
    const top = book.bids[0];
    if (!top) return null;
    return { qty: size, avg: top[0], orderPrice: top[0], maker: true, queue: top[1] };
  }
  if (!book.asks.length) return null;
  const w = walkBook(book.asks, size);
  return w.filled > 0 ? { qty: w.filled, avg: w.quote / w.filled, orderPrice: w.worstPrice, maker: false } : null;
}

/** Satış bacağı: maker ise B'nin en iyi satış fiyatına limit yaz; taker ise B'nin alış tarafında ilerle. */
function sellLeg(book: OrderBook, size: number, maker: boolean): Leg | null {
  if (maker) {
    const top = book.asks[0];
    if (!top) return null;
    return { qty: size, avg: top[0], orderPrice: top[0], maker: true, queue: top[1] };
  }
  if (!book.bids.length) return null;
  const w = walkBook(book.bids, size);
  return w.filled > 0 ? { qty: w.filled, avg: w.quote / w.filled, orderPrice: w.worstPrice, maker: false } : null;
}

const MAKER_LEGS: Record<Strategy, [boolean, boolean]> = {
  taker: [false, false],
  maker: [true, true],
  maker_taker: [true, false],
  taker_maker: [false, true],
};

/**
 * `buy` borsasında USDT al, `sell` borsasında sat; seçilen yönteme göre net kârı hesapla.
 * Komisyon her bacağın TL hacmi üzerinden (maker ya da taker oranıyla) düşülür.
 */
export function evaluate(
  buy: OrderBook,
  sell: OrderBook,
  sizeUsdt: number,
  cfg: Config,
  strategy: Strategy = "taker",
): Opportunity | null {
  const [buyMaker, sellMaker] = MAKER_LEGS[strategy];
  // Önce her bacağın ulaşabildiği miktarı bul, sonra iki bacağı aynı miktarla hesapla.
  const b0 = buyLeg(buy, sizeUsdt, buyMaker);
  const s0 = sellLeg(sell, sizeUsdt, sellMaker);
  if (!b0 || !s0) return null;
  const qty = Math.min(sizeUsdt, b0.qty, s0.qty);
  if (qty <= 0) return null;
  const b = qty === b0.qty ? b0 : buyLeg(buy, qty, buyMaker)!;
  const s = qty === s0.qty ? s0 : sellLeg(sell, qty, sellMaker)!;

  const buyFeeRate = (buyMaker ? cfg.makerFees : cfg.takerFees)[buy.exchange] ?? 0.001;
  const sellFeeRate = (sellMaker ? cfg.makerFees : cfg.takerFees)[sell.exchange] ?? 0.001;

  const cost = b.avg * qty;
  const proceeds = s.avg * qty;
  const grossProfitTry = proceeds - cost;
  const feesTry = cost * buyFeeRate + proceeds * sellFeeRate;

  let transferCostTry = 0;
  if (cfg.transferMode === "transfer") {
    transferCostTry =
      (cfg.usdtWithdrawFees[buy.exchange] ?? 0) * s.avg + (cfg.tryWithdrawFees[sell.exchange] ?? 0);
  }
  const netProfitTry = grossProfitTry - feesTry - transferCostTry;

  return {
    strategy,
    buyOn: buy.exchange,
    sellOn: sell.exchange,
    sizeUsdt: qty,
    avgBuyPrice: b.avg,
    avgSellPrice: s.avg,
    buyOrderPrice: b.orderPrice,
    sellOrderPrice: s.orderPrice,
    buyIsMaker: buyMaker,
    sellIsMaker: sellMaker,
    buyFeeRate,
    sellFeeRate,
    grossProfitTry,
    feesTry,
    transferCostTry,
    netProfitTry,
    netProfitBinde: (netProfitTry / cost) * 1000,
    buyQueueUsdt: b.queue,
    sellQueueUsdt: s.queue,
    depthLimited: qty < sizeUsdt,
    approximate: !!(buy.topOfBookOnly || sell.topOfBookOnly),
  };
}

/** Her borsa çifti (A→B) ve her yöntem için, denenen büyüklükler arasında en kârlı sonucu döndürür. */
export function evaluatePairs(books: OrderBook[], cfg: Config): PairResult[] {
  const out: PairResult[] = [];
  for (const buy of books) {
    for (const sell of books) {
      if (buy.exchange === sell.exchange) continue;
      const results: PairResult["results"] = {};
      for (const st of STRATEGIES) {
        let best: Opportunity | null = null;
        for (const size of cfg.tradeSizesUsdt) {
          const o = evaluate(buy, sell, size, cfg, st);
          if (o && (!best || o.netProfitTry > best.netProfitTry)) best = o;
        }
        if (best) results[st] = best;
      }
      out.push({ buyOn: buy.exchange, sellOn: sell.exchange, results });
    }
  }
  const bestOf = (p: PairResult) => Math.max(...Object.values(p.results).map((o) => o.netProfitBinde), -Infinity);
  return out.sort((a, b) => bestOf(b) - bestOf(a));
}

/** Tek bir yöntem için tüm çiftlerin sonuçlarını kâra göre sıralı döndürür. */
export function findOpportunities(books: OrderBook[], cfg: Config, strategy: Strategy = "taker"): Opportunity[] {
  return evaluatePairs(books, cfg)
    .map((p) => p.results[strategy])
    .filter((o): o is Opportunity => !!o)
    .sort((a, b) => b.netProfitBinde - a.netProfitBinde);
}
