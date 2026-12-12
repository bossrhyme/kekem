import ccxt, { type Exchange } from "ccxt";
import type { OrderBook } from "../types";

export const SYMBOL = "USDT/TRY";

export const CCXT_IDS = ["btcturk", "binance", "okx", "bybit", "gate", "kucoin", "mexc", "htx", "whitebit"];

// Sıcak (warm) serverless çağrıları ve bot döngüsü arasında örnekleri yeniden kullan.
const instances = new Map<string, Exchange>();
const marketsLoaded = new Map<string, Promise<unknown>>();

export function getCcxt(id: string): Exchange {
  let ex = instances.get(id);
  if (ex) return ex;
  const Ctor = (ccxt as unknown as Record<string, new (o: object) => Exchange>)[id];
  if (!Ctor) throw new Error(`ccxt bu borsayı tanımıyor: ${id}`);
  const up = id.toUpperCase();
  const opts: Record<string, unknown> = {
    enableRateLimit: true,
    timeout: 8000,
    apiKey: process.env[`${up}_API_KEY`] || undefined,
    secret: process.env[`${up}_API_SECRET`] || undefined,
    password: process.env[`${up}_API_PASSWORD`] || undefined,
    options: { defaultType: "spot" },
  };
  // Ör. OKX TR için OKX_HOSTNAME=tr.okx.com, Bybit TR için BYBIT_HOSTNAME=bybit.tr denenebilir
  const host = process.env[`${up}_HOSTNAME`];
  if (host) opts.hostname = host;
  ex = new Ctor(opts);
  // Sadece spot piyasaları yükle (vadeli/opsiyon listeleri soğuk başlatmayı yavaşlatır).
  const fm = ex.options?.fetchMarkets;
  if (fm && typeof fm === "object" && "types" in fm) {
    fm.types = Array.isArray(fm.types) ? ["spot"] : { spot: true };
  }
  instances.set(id, ex);
  return ex;
}

async function ensureMarkets(id: string, ex: Exchange) {
  let p = marketsLoaded.get(id);
  if (!p) {
    p = ex.loadMarkets().catch((e) => {
      marketsLoaded.delete(id); // sonraki denemede tekrar yükle
      throw e;
    });
    marketsLoaded.set(id, p);
  }
  await p;
}

export async function fetchCcxtBook(id: string, depth = 100): Promise<OrderBook> {
  const ex = getCcxt(id);
  await ensureMarkets(id, ex);
  if (!ex.markets?.[SYMBOL]) throw new Error(`${SYMBOL} paritesi bu borsada yok`);
  const ob = await ex.fetchOrderBook(SYMBOL, depth);
  return {
    exchange: id,
    bids: ob.bids.map(([p, q]) => [Number(p), Number(q)]),
    asks: ob.asks.map(([p, q]) => [Number(p), Number(q)]),
    timestamp: ob.timestamp ?? Date.now(),
  };
}
