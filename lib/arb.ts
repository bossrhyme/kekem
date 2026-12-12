import type { Config } from "./config";
import type { Level, OrderBook, Opportunity } from "./types";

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

/**
 * `buy` borsasında USDT al, `sell` borsasında sat.
 * Komisyonlar her bacağın TL hacmi üzerinden taker oranıyla düşülür.
 * transfer modunda: alınan USDT'nin karşıya gönderim ücreti + TL çekim ücreti de düşülür.
 */
export function evaluate(
  buy: OrderBook,
  sell: OrderBook,
  sizeUsdt: number,
  cfg: Config,
): Opportunity | null {
  if (!buy.asks.length || !sell.bids.length) return null;

  const qty = Math.min(sizeUsdt, bookDepth(buy.asks), bookDepth(sell.bids));
  if (qty <= 0) return null;

  const b = walkBook(buy.asks, qty);
  const s = walkBook(sell.bids, qty);

  const feeBuy = cfg.takerFees[buy.exchange] ?? 0.001;
  const feeSell = cfg.takerFees[sell.exchange] ?? 0.001;

  const avgBuyPrice = b.quote / b.filled;
  const avgSellPrice = s.quote / s.filled;

  const grossProfitTry = s.quote - b.quote;
  const feesTry = b.quote * feeBuy + s.quote * feeSell;

  let transferCostTry = 0;
  if (cfg.transferMode === "transfer") {
    transferCostTry =
      (cfg.usdtWithdrawFees[buy.exchange] ?? 0) * avgSellPrice +
      (cfg.tryWithdrawFees[sell.exchange] ?? 0);
  }

  const netProfitTry = grossProfitTry - feesTry - transferCostTry;
  const bestAsk = buy.asks[0][0];
  const bestBid = sell.bids[0][0];

  return {
    buyOn: buy.exchange,
    sellOn: sell.exchange,
    sizeUsdt: qty,
    avgBuyPrice,
    avgSellPrice,
    worstBuyPrice: b.worstPrice,
    worstSellPrice: s.worstPrice,
    grossProfitTry,
    feesTry,
    transferCostTry,
    netProfitTry,
    netProfitPct: (netProfitTry / b.quote) * 100,
    rawSpreadPct: ((bestBid - bestAsk) / bestAsk) * 100,
    depthLimited: qty < sizeUsdt,
    approximate: !!(buy.topOfBookOnly || sell.topOfBookOnly),
  };
}

/** Her borsa çifti (A→B) için, denenen büyüklükler arasında en kârlı sonucu döndürür. */
export function findOpportunities(books: OrderBook[], cfg: Config): Opportunity[] {
  const out: Opportunity[] = [];
  for (const buy of books) {
    for (const sell of books) {
      if (buy.exchange === sell.exchange) continue;
      let best: Opportunity | null = null;
      for (const size of cfg.tradeSizesUsdt) {
        const o = evaluate(buy, sell, size, cfg);
        if (o && (!best || o.netProfitTry > best.netProfitTry)) best = o;
      }
      if (best) out.push(best);
    }
  }
  return out.sort((a, b) => b.netProfitPct - a.netProfitPct);
}
