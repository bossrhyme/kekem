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

/**
 * Emir yöntemi (alış bacağı _ satış bacağı):
 *  - taker:        A'dan piyasa al, B'ye piyasa sat (anında, iki taraf taker komisyonu)
 *  - maker:        A'da limit al (A'nın en iyi alış fiyatına yaz), B'de limit sat (B'nin en iyi satış fiyatına yaz)
 *  - maker_taker:  A'da limit al, dolan kısmı B'de piyasa ile sat
 *  - taker_maker:  B'de limit sat, dolan kısmı A'dan piyasa ile al
 */
export type Strategy = "taker" | "maker" | "maker_taker" | "taker_maker";
export const STRATEGIES: Strategy[] = ["maker", "maker_taker", "taker_maker", "taker"];

export const STRATEGY_LABELS: Record<Strategy, string> = {
  taker: "Piyasa al + piyasa sat",
  maker: "Limit al + limit sat",
  maker_taker: "Limit al + piyasa sat",
  taker_maker: "Piyasa al + limit sat",
};

export interface Opportunity {
  strategy: Strategy;
  buyOn: string;
  sellOn: string;
  /** Hesaplanan miktar (USDT); piyasa bacağında defter yetmezse kısalır */
  sizeUsdt: number;
  /** Alış bacağının ortalama fiyatı (limitte = yazılan fiyat) */
  avgBuyPrice: number;
  avgSellPrice: number;
  /** Emir fiyatları: limit bacakta yazılacak fiyat, piyasa bacağında defterde ulaşılan en kötü fiyat */
  buyOrderPrice: number;
  sellOrderPrice: number;
  buyIsMaker: boolean;
  sellIsMaker: boolean;
  buyFeeRate: number;
  sellFeeRate: number;
  grossProfitTry: number;
  feesTry: number;
  transferCostTry: number;
  netProfitTry: number;
  /** Net kâr / alışa harcanan TL × 1000 */
  netProfitBinde: number;
  /** Limit bacakta aynı fiyatta önünüzde bekleyen miktar (USDT) */
  buyQueueUsdt?: number;
  sellQueueUsdt?: number;
  depthLimited: boolean;
  /** Kaynaklardan biri sadece top-of-book veriyorsa derinlik varsayılmıştır */
  approximate: boolean;
}

export interface PairResult {
  buyOn: string;
  sellOn: string;
  results: Partial<Record<Strategy, Opportunity>>;
}
