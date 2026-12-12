import { STRATEGIES, type Strategy } from "./types";

export type TransferMode = "inventory" | "transfer";

export interface Config {
  exchanges: string[];
  takerFees: Record<string, number>;
  makerFees: Record<string, number>;
  usdtWithdrawFees: Record<string, number>;
  tryWithdrawFees: Record<string, number>;
  transferMode: TransferMode;
  tradeSizesUsdt: number[];
  /** Borsa tablosundaki ortalama alış/satış fiyatlarının hesaplandığı büyüklük (USDT) */
  refSizeUsdt: number;
  /** Bildirim / işlem eşiği (binde) */
  minProfitBinde: number;
  /** Bildirim gönderilecek yöntemler */
  alertStrategies: Strategy[];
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
 * Varsayılan komisyonlar. BUNLAR TAHMİNİDİR: borsalar oranları sık değiştirir ve hacim
 * seviyenize göre farklıdır. TAKER_FEES ve MAKER_FEES ile kendi oranlarınızı girin.
 * Maker varsayılanı temkinli olsun diye taker ile aynı tutuldu.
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
export const DEFAULT_MAKER_FEES: Record<string, number> = { ...DEFAULT_TAKER_FEES };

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
  const alerts = parseList(env.ALERT_STRATEGIES).filter((s): s is Strategy =>
    (STRATEGIES as string[]).includes(s),
  );
  // Eski MIN_PROFIT_PCT (yüzde) hâlâ kabul edilir: %0,15 = binde 1,5
  const minBinde =
    env.MIN_PROFIT_BINDE !== undefined && env.MIN_PROFIT_BINDE !== ""
      ? Number(env.MIN_PROFIT_BINDE)
      : env.MIN_PROFIT_PCT !== undefined && env.MIN_PROFIT_PCT !== ""
        ? Number(env.MIN_PROFIT_PCT) * 10
        : 0.5;
  return {
    exchanges: exchanges.length ? exchanges : [...ALL_EXCHANGES],
    takerFees: { ...DEFAULT_TAKER_FEES, ...parseJson(env.TAKER_FEES, {}) },
    makerFees: { ...DEFAULT_MAKER_FEES, ...parseJson(env.MAKER_FEES, {}) },
    usdtWithdrawFees: parseJson(env.USDT_WITHDRAW_FEES, {}),
    tryWithdrawFees: parseJson(env.TRY_WITHDRAW_FEES, {}),
    transferMode: mode === "transfer" ? "transfer" : "inventory",
    tradeSizesUsdt: sizes.length ? sizes : [1_000_000],
    refSizeUsdt: Number(env.REF_SIZE_USDT) > 0 ? Number(env.REF_SIZE_USDT) : 1_000_000,
    minProfitBinde: minBinde,
    alertStrategies: alerts.length ? alerts : [...STRATEGIES],
  };
}
