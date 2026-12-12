export type TransferMode = "inventory" | "transfer";

export interface Config {
  exchanges: string[];
  takerFees: Record<string, number>;
  usdtWithdrawFees: Record<string, number>;
  tryWithdrawFees: Record<string, number>;
  transferMode: TransferMode;
  tradeSizesUsdt: number[];
  /** Borsa tablosundaki ortalama alış/satış fiyatlarının hesaplandığı büyüklük (USDT) */
  refSizeUsdt: number;
  minProfitPct: number;
}

export const ALL_EXCHANGES = [
  "btcturk",
  "binance",
  "okx",
  "bybit",
  "gate",
  "kucoin",
  "mexc",
  "htx",
  "whitebit",
  "binancetr",
  "paribu",
  "cointr",
] as const;

/**
 * Varsayılan taker komisyonları. BUNLAR TAHMİNİDİR: borsalar oranları sık değiştirir
 * ve hacim seviyenize göre farklıdır. TAKER_FEES ile kendi oranlarınızı girin.
 */
export const DEFAULT_TAKER_FEES: Record<string, number> = {
  btcturk: 0.0009,
  binance: 0.001,
  okx: 0.001,
  bybit: 0.001,
  gate: 0.002,
  kucoin: 0.001,
  mexc: 0.0005,
  htx: 0.002,
  whitebit: 0.001,
  binancetr: 0.001,
  paribu: 0.0035,
  cointr: 0.001,
};

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`Geçersiz JSON ortam değişkeni: ${raw.slice(0, 60)}`);
  }
}

function parseList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const exchanges = parseList(env.EXCHANGES);
  const sizes = parseList(env.TRADE_SIZES_USDT).map(Number).filter((n) => n > 0);
  const mode = (env.TRANSFER_MODE ?? "inventory") as TransferMode;
  return {
    exchanges: exchanges.length ? exchanges : [...ALL_EXCHANGES],
    takerFees: { ...DEFAULT_TAKER_FEES, ...parseJson(env.TAKER_FEES, {}) },
    usdtWithdrawFees: parseJson(env.USDT_WITHDRAW_FEES, {}),
    tryWithdrawFees: parseJson(env.TRY_WITHDRAW_FEES, {}),
    transferMode: mode === "transfer" ? "transfer" : "inventory",
    tradeSizesUsdt: sizes.length ? sizes : [50000],
    refSizeUsdt: Number(env.REF_SIZE_USDT) > 0 ? Number(env.REF_SIZE_USDT) : 50000,
    minProfitPct: Number(env.MIN_PROFIT_PCT ?? 0.15),
  };
}
