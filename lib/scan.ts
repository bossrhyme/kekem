import { evaluatePairs, walkBook } from "./arb";
import { loadConfig, type Config } from "./config";
import { fetchAllBooks } from "./exchanges";
import { STRATEGY_LABELS, type BookResult, type Opportunity, type OrderBook, type PairResult } from "./types";

export interface ScanResult {
  at: string;
  config: Pick<
    Config,
    "transferMode" | "tradeSizesUsdt" | "refSizeUsdt" | "minProfitBinde" | "alertStrategies" | "takerFees" | "makerFees"
  >;
  exchanges: Array<{
    exchange: string;
    ok: boolean;
    error?: string;
    latencyMs: number;
    bestBid?: number;
    bestAsk?: number;
    spreadBinde?: number;
    /** refSizeUsdt kadar piyasa alımında ortalama fiyat (asks üzerinde) */
    avgBuyRef?: number;
    /** refSizeUsdt kadar piyasa satımında ortalama fiyat (bids üzerinde) */
    avgSellRef?: number;
    /** Defterde refSizeUsdt için yeterli derinlik yoksa ulaşılabilen miktar */
    buyDepthUsdt?: number;
    sellDepthUsdt?: number;
    takerFee: number;
    makerFee: number;
    approximate?: boolean;
  }>;
  /** Her A→B çifti için dört yöntemin sonucu, en kârlı yönteme göre sıralı */
  pairs: PairResult[];
  /** alertStrategies içindeki, eşiği geçen sonuçlar (kâra göre sıralı) */
  profitable: Opportunity[];
}

export async function runScan(cfg: Config = loadConfig()): Promise<ScanResult> {
  const results: BookResult[] = await fetchAllBooks(cfg.exchanges);
  const books = results.filter((r) => r.ok && r.book).map((r) => r.book as OrderBook);
  const pairs = evaluatePairs(books, cfg);
  const pick = (m: Record<string, number>) => Object.fromEntries(cfg.exchanges.map((e) => [e, m[e] ?? 0.001]));

  const profitable = pairs
    .flatMap((p) => cfg.alertStrategies.map((s) => p.results[s]))
    .filter((o): o is Opportunity => !!o && o.netProfitBinde >= cfg.minProfitBinde)
    .sort((a, b) => b.netProfitBinde - a.netProfitBinde);

  return {
    at: new Date().toISOString(),
    config: {
      transferMode: cfg.transferMode,
      tradeSizesUsdt: cfg.tradeSizesUsdt,
      refSizeUsdt: cfg.refSizeUsdt,
      minProfitBinde: cfg.minProfitBinde,
      alertStrategies: cfg.alertStrategies,
      takerFees: pick(cfg.takerFees),
      makerFees: pick(cfg.makerFees),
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
        spreadBinde: bid && ask ? ((ask - bid) / ask) * 1000 : undefined,
        avgBuyRef: wb && wb.filled > 0 ? wb.quote / wb.filled : undefined,
        avgSellRef: ws && ws.filled > 0 ? ws.quote / ws.filled : undefined,
        buyDepthUsdt: wb?.filled,
        sellDepthUsdt: ws?.filled,
        takerFee: cfg.takerFees[r.exchange] ?? 0.001,
        makerFee: cfg.makerFees[r.exchange] ?? 0.001,
        approximate: r.book?.topOfBookOnly,
      };
    }),
    pairs,
    profitable,
  };
}

const tl = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 0 });

export function formatOpportunity(o: Opportunity): string {
  const leg = (maker: boolean) => (maker ? "limit" : "piyasa");
  return (
    `🟢 ${o.buyOn.toUpperCase()} → ${o.sellOn.toUpperCase()} · ${STRATEGY_LABELS[o.strategy]}\n` +
    `Al (${leg(o.buyIsMaker)}): ${o.avgBuyPrice.toFixed(4)}  Sat (${leg(o.sellIsMaker)}): ${o.avgSellPrice.toFixed(4)}\n` +
    `Miktar: ${tl(o.sizeUsdt)} USDT${o.depthLimited ? " (defter yetmedi)" : ""}\n` +
    `Net: ${tl(o.netProfitTry)} TL · binde ${o.netProfitBinde.toFixed(2)}` +
    ` | komisyon ${tl(o.feesTry)} TL` +
    (o.transferCostTry ? ` | transfer ${tl(o.transferCostTry)} TL` : "") +
    (o.buyIsMaker && o.buyQueueUsdt !== undefined ? `\nAlış kuyruğunda önünüzde: ${tl(o.buyQueueUsdt)} USDT` : "") +
    (o.sellIsMaker && o.sellQueueUsdt !== undefined ? `\nSatış kuyruğunda önünüzde: ${tl(o.sellQueueUsdt)} USDT` : "") +
    (o.approximate ? "\n⚠️ Bir taraf sadece ticker veriyor, derinlik tahmini" : "")
  );
}
