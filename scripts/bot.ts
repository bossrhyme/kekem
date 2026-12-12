/**
 * Sürekli çalışan bot (VPS / sunucu için — Vercel'de DEĞİL).
 *
 * Strateji: "envanter" arbitrajı. Her iki borsada da önceden TL ve USDT bakiyesi tutulur.
 * Fırsat görülünce aynı anda ucuz borsadan USDT alınır, pahalı borsada USDT satılır.
 * Bakiyeler zamanla bir tarafa kayar; ara sıra elle (veya ayrı bir süreçle) dengelenir.
 *
 * LIVE_TRADING=true olmadıkça hiçbir emir gönderilmez (kağıt üzerinde işlem).
 * Sadece ccxt borsalarında (btcturk, binance, okx …) emir verebilir.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { loadConfig } from "../lib/config";
import { CCXT_IDS, SYMBOL, getCcxt } from "../lib/exchanges/ccxt";
import { formatOpportunity, runScan } from "../lib/scan";
import { sendTelegram } from "../lib/telegram";
import type { Order } from "ccxt";
import type { Opportunity } from "../lib/types";

const cfg = loadConfig();
const LIVE = process.env.LIVE_TRADING === "true";
const INTERVAL = Number(process.env.BOT_INTERVAL_MS ?? 3000);
const MAX_USDT = Number(process.env.MAX_TRADE_USDT ?? 1000);
const COOLDOWN_MS = Number(process.env.BOT_COOLDOWN_MS ?? 15000);
const FILL_WAIT_MS = Number(process.env.BOT_FILL_WAIT_MS ?? 1500);

mkdirSync("logs", { recursive: true });
const log = (event: string, data: object) => {
  const line = JSON.stringify({ t: new Date().toISOString(), event, ...data });
  console.log(line);
  appendFileSync("logs/trades.jsonl", line + "\n");
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freeBalance(id: string, asset: "TRY" | "USDT"): Promise<number> {
  const bal = await getCcxt(id).fetchBalance();
  return Number((bal.free as unknown as Record<string, number>)[asset] ?? 0);
}

async function execute(o: Opportunity) {
  const buyEx = getCcxt(o.buyOn);
  const sellEx = getCcxt(o.sellOn);
  const fee = cfg.takerFees[o.buyOn] ?? 0.001;

  let amount = Math.min(o.sizeUsdt, MAX_USDT);
  const [tryFree, usdtFree] = await Promise.all([freeBalance(o.buyOn, "TRY"), freeBalance(o.sellOn, "USDT")]);
  amount = Math.min(amount, tryFree / (o.worstBuyPrice * (1 + fee)), usdtFree);
  const minAmount = Number(buyEx.markets?.[SYMBOL]?.limits?.amount?.min ?? 1);
  if (amount < Math.max(minAmount, 10)) {
    log("skip_balance", { buyOn: o.buyOn, sellOn: o.sellOn, tryFree, usdtFree });
    return;
  }

  const amt = Number(buyEx.amountToPrecision(SYMBOL, amount));
  const buyPx = Number(buyEx.priceToPrecision(SYMBOL, o.worstBuyPrice));
  const sellPx = Number(sellEx.priceToPrecision(SYMBOL, o.worstSellPrice));

  // İki bacak aynı anda; fiyatlar defterde görülen en kötü seviye (marketable limit).
  const [b, s] = await Promise.allSettled([
    buyEx.createOrder(SYMBOL, "limit", "buy", amt, buyPx),
    sellEx.createOrder(SYMBOL, "limit", "sell", amt, sellPx),
  ]);
  log("placed", {
    buy: b.status === "fulfilled" ? b.value.id : String((b as PromiseRejectedResult).reason),
    sell: s.status === "fulfilled" ? s.value.id : String((s as PromiseRejectedResult).reason),
    amt,
    buyPx,
    sellPx,
  });

  await sleep(FILL_WAIT_MS);

  const settle = async (ex: typeof buyEx, r: PromiseSettledResult<Order>) => {
    if (r.status !== "fulfilled" || !r.value.id) return 0;
    let ord = await ex.fetchOrder(r.value.id, SYMBOL);
    if (ord.status === "open") {
      await ex.cancelOrder(r.value.id, SYMBOL).catch(() => undefined);
      ord = await ex.fetchOrder(r.value.id, SYMBOL);
    }
    return Number(ord.filled ?? 0);
  };
  const [boughtQty, soldQty] = await Promise.all([settle(buyEx, b), settle(sellEx, s)]);
  const imbalance = boughtQty - soldQty;
  log("filled", { buyOn: o.buyOn, sellOn: o.sellOn, boughtQty, soldQty, imbalance });

  if (Math.abs(imbalance) > 1) {
    const msg = `⚠️ Bacak dengesizliği: ${o.buyOn} alınan ${boughtQty}, ${o.sellOn} satılan ${soldQty}. Elle kontrol edin.`;
    console.warn(msg);
    await sendTelegram(msg).catch(() => undefined);
  }
}

async function main() {
  console.log(`Bot başladı · ${LIVE ? "CANLI İŞLEM" : "kağıt üzerinde (LIVE_TRADING=false)"} · borsalar: ${cfg.exchanges.join(", ")}`);
  if (LIVE) {
    for (const id of cfg.exchanges.filter((e) => CCXT_IDS.includes(e))) {
      await getCcxt(id).loadMarkets();
    }
  }
  let lastTradeAt = 0;

  for (;;) {
    try {
      const r = await runScan(cfg);
      const candidates = r.profitable.filter(
        (o) => !o.approximate && CCXT_IDS.includes(o.buyOn) && CCXT_IDS.includes(o.sellOn),
      );
      const best = candidates[0] ?? r.profitable[0];

      if (best && Date.now() - lastTradeAt > COOLDOWN_MS) {
        log("opportunity", best);
        await sendTelegram(formatOpportunity(best)).catch(() => undefined);
        if (LIVE && candidates[0]) {
          await execute(candidates[0]);
        } else {
          log("paper_trade", { buyOn: best.buyOn, sellOn: best.sellOn, netProfitTry: best.netProfitTry });
        }
        lastTradeAt = Date.now();
      } else if (r.opportunities[0]) {
        const o = r.opportunities[0];
        process.stdout.write(
          `\r${new Date().toLocaleTimeString("tr-TR")} en iyi: ${o.buyOn}→${o.sellOn} net %${o.netProfitPct.toFixed(3)}      `,
        );
      }
    } catch (e) {
      log("error", { message: (e as Error).message });
    }
    await sleep(INTERVAL);
  }
}

main();
