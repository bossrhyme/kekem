import { findOpportunities } from "./arb";
import { loadConfig, type Config } from "./config";
import { fetchAllBooks } from "./exchanges";
import type { BookResult, Opportunity, OrderBook } from "./types";

export interface ScanResult {
  at: string;
  config: Pick<Config, "transferMode" | "tradeSizesUsdt" | "minProfitPct" | "takerFees">;
  exchanges: Array<{
    exchange: string;
    ok: boolean;
    error?: string;
    latencyMs: number;
    bestBid?: number;
    bestAsk?: number;
    spreadPct?: number;
    takerFee: number;
    approximate?: boolean;
  }>;
  opportunities: Opportunity[];
  profitable: Opportunity[];
}

export async function runScan(cfg: Config = loadConfig()): Promise<ScanResult> {
  const results: BookResult[] = await fetchAllBooks(cfg.exchanges);
  const books = results.filter((r) => r.ok && r.book).map((r) => r.book as OrderBook);
  const opportunities = findOpportunities(books, cfg);

  return {
    at: new Date().toISOString(),
    config: {
      transferMode: cfg.transferMode,
      tradeSizesUsdt: cfg.tradeSizesUsdt,
      minProfitPct: cfg.minProfitPct,
      takerFees: Object.fromEntries(cfg.exchanges.map((e) => [e, cfg.takerFees[e] ?? 0.001])),
    },
    exchanges: results.map((r) => {
      const bid = r.book?.bids[0]?.[0];
      const ask = r.book?.asks[0]?.[0];
      return {
        exchange: r.exchange,
        ok: r.ok,
        error: r.error,
        latencyMs: r.latencyMs,
        bestBid: bid,
        bestAsk: ask,
        spreadPct: bid && ask ? ((ask - bid) / ask) * 100 : undefined,
        takerFee: cfg.takerFees[r.exchange] ?? 0.001,
        approximate: r.book?.topOfBookOnly,
      };
    }),
    opportunities,
    profitable: opportunities.filter((o) => o.netProfitPct >= cfg.minProfitPct),
  };
}

export function formatOpportunity(o: Opportunity): string {
  return (
    `🟢 ${o.buyOn.toUpperCase()} → ${o.sellOn.toUpperCase()}\n` +
    `Al: ${o.avgBuyPrice.toFixed(4)}  Sat: ${o.avgSellPrice.toFixed(4)}\n` +
    `Miktar: ${o.sizeUsdt.toFixed(0)} USDT${o.depthLimited ? " (derinlikle sınırlı)" : ""}\n` +
    `Net kâr: ${o.netProfitTry.toFixed(2)} TL (%${o.netProfitPct.toFixed(3)})` +
    `  | komisyon ${o.feesTry.toFixed(2)} TL` +
    (o.transferCostTry ? ` | transfer ${o.transferCostTry.toFixed(2)} TL` : "") +
    (o.approximate ? "\n⚠️ Bir taraf sadece ticker veriyor, derinlik tahmini" : "")
  );
}
