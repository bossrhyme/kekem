/**
 * ccxt'de bulunmayan Türk borsaları için doğrudan REST adaptörleri.
 * DİKKAT: Bu endpoint'ler geliştirme ortamından doğrulanamadı. Hata verirlerse
 * tarayıcı/terminalden URL'yi açıp cevabı kontrol edin ve parse kısmını güncelleyin.
 */
import type { Level, OrderBook } from "../types";

async function getJson(url: string, timeoutMs = 8000): Promise<unknown> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: "application/json", "user-agent": "usdt-try-arb/0.1" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

const toLevels = (rows: unknown): Level[] =>
  Array.isArray(rows)
    ? rows
        .map((r) => (Array.isArray(r) ? r : [(r as any).price, (r as any).qty ?? (r as any).quantity]))
        .map(([p, q]) => [Number(p), Number(q)] as Level)
        .filter(([p, q]) => p > 0 && q > 0)
    : [];

/** Binance TR — https://www.binance.tr/open/v1/market/depth?symbol=USDT_TRY */
export async function fetchBinanceTr(depth = 50): Promise<OrderBook> {
  const base = process.env.BINANCETR_BASE_URL || "https://www.binance.tr";
  const j = (await getJson(`${base}/open/v1/market/depth?symbol=USDT_TRY&limit=${depth}`)) as any;
  if (j && typeof j.code === "number" && j.code !== 0) throw new Error(`Binance TR: ${j.msg ?? j.code}`);
  const d = j?.data ?? j;
  const bids = toLevels(d?.bids).sort((a, b) => b[0] - a[0]);
  const asks = toLevels(d?.asks).sort((a, b) => a[0] - b[0]);
  if (!bids.length || !asks.length) throw new Error("Binance TR: beklenmeyen cevap formatı");
  return { exchange: "binancetr", bids, asks, timestamp: Number(j?.timestamp) || Date.now() };
}

/**
 * Paribu — herkese açık emir defteri yok; ticker'daki en iyi alış/satış kullanılır.
 * Derinlik bilinmediği için miktar çok büyük varsayılır ve sonuç "yaklaşık" işaretlenir.
 */
export async function fetchParibu(): Promise<OrderBook> {
  const url = process.env.PARIBU_TICKER_URL || "https://www.paribu.com/ticker";
  const j = (await getJson(url)) as any;
  const t = j?.USDT_TL ?? j?.data?.USDT_TL ?? j?.["usdt-tl"] ?? j?.data?.["usdt-tl"];
  const bid = Number(t?.highestBid ?? t?.bid);
  const ask = Number(t?.lowestAsk ?? t?.ask);
  if (!(bid > 0 && ask > 0)) throw new Error("Paribu: USDT_TL ticker bulunamadı / format değişmiş");
  const assumedQty = Number(process.env.PARIBU_ASSUMED_DEPTH_USDT ?? 2000);
  return {
    exchange: "paribu",
    bids: [[bid, assumedQty]],
    asks: [[ask, assumedQty]],
    timestamp: Date.now(),
    topOfBookOnly: true,
  };
}
