/**
 * ccxt'de bulunmayan Türk borsaları için doğrudan REST adaptörleri.
 * DİKKAT: Bu endpoint'ler geliştirme ortamından doğrulanamadı. Hata verirlerse
 * tarayıcı/terminalden URL'yi açıp cevabı kontrol edin ve parse kısmını güncelleyin.
 */
import type { Level, OrderBook } from "../types";

async function getJson(url: string, timeoutMs = 8000): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json", "user-agent": "usdt-try-arb/0.1" },
      cache: "no-store",
    });
  } catch (e) {
    const cause = (e as { cause?: { code?: string; message?: string } }).cause;
    throw new Error(`${url} isteği başarısız: ${cause?.code ?? cause?.message ?? (e as Error).message}`);
  }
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
export async function fetchBinanceTr(depth = 100): Promise<OrderBook> {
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

/**
 * CoinTR — iki API sürümü denenir:
 *  1) v2 (güncel): https://api.cointr.com/api/v2/spot/market/orderbook?symbol=USDTTRY&limit=100
 *     Doküman: https://www.cointr.com/api-doc/spot/market/get-orderbook
 *  2) v1 (eski CoinTR Pro): https://api.cointr.pro/v1/spot/market/depths?instId=USDTTRY&limit=100
 * Cevap: { code, msg, data: { asks: [["fiyat","miktar"]], bids: [...], ts | uTime } }
 * Adresler COINTR_V2_URL / COINTR_BASE_URL ile değiştirilebilir.
 */
const COINTR_OK = new Set(["0", "00000", "200"]);

function parseCoinTr(j: any): OrderBook {
  if (j && j.code !== undefined && !COINTR_OK.has(String(j.code))) {
    throw new Error(`kod ${j.code}${j.msg ? `: ${j.msg}` : ""}`);
  }
  const d = Array.isArray(j?.data) ? j.data[0] : (j?.data ?? j);
  const bids = toLevels(d?.bids).sort((a, b) => b[0] - a[0]);
  const asks = toLevels(d?.asks).sort((a, b) => a[0] - b[0]);
  if (!bids.length || !asks.length) throw new Error("beklenmeyen cevap formatı");
  return { exchange: "cointr", bids, asks, timestamp: Number(d?.ts ?? d?.uTime) || Date.now() };
}

export async function fetchCoinTr(depth = 100): Promise<OrderBook> {
  const v2 = process.env.COINTR_V2_URL || "https://api.cointr.com";
  const v1 = process.env.COINTR_BASE_URL || "https://api.cointr.pro";
  const urls = [
    `${v2}/api/v2/spot/market/orderbook?symbol=USDTTRY&limit=${depth}`,
    `${v1}/v1/spot/market/depths?instId=USDTTRY&limit=${depth}`,
  ];
  const errors: string[] = [];
  for (const url of urls) {
    try {
      return parseCoinTr(await getJson(url));
    } catch (e) {
      errors.push(`${new URL(url).host}: ${(e as Error).message}`);
    }
  }
  throw new Error(`CoinTR alınamadı → ${errors.join(" | ")}`);
}
