import type { BookResult, OrderBook } from "../types";
import { CCXT_IDS, fetchCcxtBook } from "./ccxt";
import { fetchBinanceTr, fetchCoinTr, fetchParibu } from "./custom";

const CUSTOM: Record<string, () => Promise<OrderBook>> = {
  binancetr: () => fetchBinanceTr(),
  paribu: () => fetchParibu(),
  cointr: () => fetchCoinTr(),
};

export async function fetchBook(id: string): Promise<BookResult> {
  const t0 = Date.now();
  try {
    let book: OrderBook;
    if (CUSTOM[id]) book = await CUSTOM[id]();
    else if (CCXT_IDS.includes(id)) book = await fetchCcxtBook(id);
    else throw new Error("Bilinmeyen borsa");
    return { exchange: id, ok: true, book, latencyMs: Date.now() - t0 };
  } catch (e) {
    return { exchange: id, ok: false, error: (e as Error).message, latencyMs: Date.now() - t0 };
  }
}

/** Tüm borsaları paralel çeker; biri çökse de diğerleri döner. */
export function fetchAllBooks(ids: string[]): Promise<BookResult[]> {
  return Promise.all(ids.map(fetchBook));
}
