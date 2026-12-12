/** [fiyat (TRY), miktar (USDT)] */
export type Level = [number, number];

export interface OrderBook {
  exchange: string;
  bids: Level[]; // yüksekten düşüğe
  asks: Level[]; // düşükten yükseğe
  timestamp: number; // ms
  /** true ise kaynak sadece en iyi alış/satış veriyor (derinlik yok) */
  topOfBookOnly?: boolean;
}

export interface BookResult {
  exchange: string;
  ok: boolean;
  book?: OrderBook;
  error?: string;
  latencyMs: number;
}

export interface Opportunity {
  buyOn: string;
  sellOn: string;
  sizeUsdt: number;
  /** Alış tarafındaki ortalama fiyat (TRY/USDT) */
  avgBuyPrice: number;
  /** Satış tarafındaki ortalama fiyat (TRY/USDT) */
  avgSellPrice: number;
  /** Emir defterinde gidilecek en kötü fiyatlar (limit emir için) */
  worstBuyPrice: number;
  worstSellPrice: number;
  grossProfitTry: number;
  feesTry: number;
  transferCostTry: number;
  netProfitTry: number;
  /** Net kâr / harcanan TL * 100 */
  netProfitPct: number;
  /** Ham fiyat farkı (best bid B - best ask A) / best ask A * 100 */
  rawSpreadPct: number;
  /** Derinlik yetersizse işlem büyüklüğü kısalır */
  depthLimited: boolean;
  /** Kaynaklardan biri sadece top-of-book veriyorsa derinlik varsayılmıştır */
  approximate: boolean;
}
