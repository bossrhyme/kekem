import { findOpportunities, walkBook } from "./arb";
import { loadConfig, type Config } from "./config";
import { fetchAllBooks } from "./exchanges";
import type { BookResult, Opportunity, OrderBook } from "./types";

export interface ScanResult {
  at: string;
  config: Pick<Config, "transferMode" | "tradeSizesUsdt" | "refSizeUsdt" | "minProfitPct" | "takerFees">;
  exchanges: Array<{
    exchange: string;
    ok: boolean;
    error?: string;
    latencyMs: number;
    bestBid?: number;
    bestAsk?: number;
    spreadPct?: number;
    /** refSizeUsdt kadar alımda ortalama fiyat (asks üzerinde) */
    avgBuyRef?: number;
    /** refSizeUsdt kadar satımda ortalama fiyat (bids üzerinde) */
    avgSellRef?: number;
    /** Defterde refSizeUsdt için yeterli derinlik yoksa ulaşılabilen miktar */
    buyDepthUsdt?: number;
    sellDepthUsdt?: number;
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
      refSizeUsdt: cfg.refSizeUsdt,
      minProfitPct: cfg.minProfitPct,
      takerFees: Object.fromEntries(cfg.exchanges.map((e) => [e, cfg.takerFees[e] ?? 0.001])),
    },
    exchanges: results.map((r) => {
      const bid = r.book?.bids[0]?.[0];
      const ask = r.book?.asks[0]?.[0];
      const wb = r.book && !r.book.topOfBookOnly ? walkBook(r.book.asks, cfg.refSizeUsdt) : undefined;
      const ws = r.book && !r.book.topOfBookOnly ? walkBook(r.book.bids, cfg.refSizeUsdt) : undefined;
      return {
        exchange: r.exchange,
        ok: r.ok,
        error: r.error,
        latencyMs: r.latencyMs,
        bestBid: bid,
        bestAsk: ask,
        spreadPct: bid && ask ? ((ask - bid) / ask) * 100 : undefined,
        avgBuyRef: wb && wb.filled > 0 ? wb.quote / wb.filled : undefined,
        avgSellRef: ws && ws.filled > 0 ? ws.quote / ws.filled : undefined,
        buyDepthUsdt: wb?.filled,
        sellDepthUsdt: ws?.filled,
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
