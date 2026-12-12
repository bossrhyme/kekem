/**
 * Sürekli çalışan bot (VPS / sunucu için — Vercel'de DEĞİL).
 *
 * BOT_STRATEGY ile emir yöntemi seçilir:
 *   maker        A'da limit al (A'nın en iyi alış fiyatına), B'de limit sat (B'nin en iyi satış fiyatına).
 *                MAKER_TIMEOUT_MS içinde dolmayan kısım iptal edilir; iki bacak arasında kalan fark
 *                geride kalan bacak piyasa emriyle tamamlanarak kapatılır.
 *   maker_taker  A'da limit al; her dolan parça anında B'de piyasa emriyle satılır.
 *   taker_maker  B'de limit sat; her dolan parça anında A'dan piyasa emriyle alınır.
 *   taker        İki tarafa aynı anda piyasa (hemen dolan limit) emri.
 *
 * Strateji "envanter" arbitrajıdır: iki borsada da önceden TL ve USDT bakiyesi tutulur.
 * LIVE_TRADING=true olmadıkça hiçbir emir gönderilmez (kağıt üzerinde işlem).
 * Sadece ccxt borsalarında (btcturk, binance, okx …) emir verebilir.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { loadConfig } from "../lib/config";
import { CCXT_IDS, fetchCcxtBook, getCcxt } from "../lib/exchanges/ccxt";
import { createExecutor } from "../lib/executor";
import { formatOpportunity, runScan } from "../lib/scan";
import { sendTelegram } from "../lib/telegram";
import { STRATEGIES, STRATEGY_LABELS, type Opportunity, type Strategy } from "../lib/types";

const cfg = loadConfig();
const env = process.env;
const STRATEGY = (STRATEGIES as string[]).includes(env.BOT_STRATEGY ?? "") ? (env.BOT_STRATEGY as Strategy) : "maker";
const LIVE = env.LIVE_TRADING === "true";
const INTERVAL = Number(env.BOT_INTERVAL_MS ?? 3000);
const MAX_USDT = Number(env.MAX_TRADE_USDT ?? 1000);
const COOLDOWN_MS = Number(env.BOT_COOLDOWN_MS ?? 15000);
const FILL_WAIT_MS = Number(env.BOT_FILL_WAIT_MS ?? 1500);
const POLL_MS = Number(env.BOT_POLL_MS ?? 2000);
const MAKER_TIMEOUT_MS = Number(env.MAKER_TIMEOUT_MS ?? 60000);
const MIN_USDT = 10;

mkdirSync("logs", { recursive: true });
const log = (event: string, data: object) => {
  const line = JSON.stringify({ t: new Date().toISOString(), strategy: STRATEGY, event, ...data });
  console.log(line);
  appendFileSync("logs/trades.jsonl", line + "\n");
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const notify = (text: string) => sendTelegram(text).catch(() => false);

const { execute } = createExecutor({
  cfg,
  getEx: getCcxt,
  fetchBook: fetchCcxtBook,
  log,
  notify,
  maxUsdt: MAX_USDT,
  fillWaitMs: FILL_WAIT_MS,
  pollMs: POLL_MS,
  makerTimeoutMs: MAKER_TIMEOUT_MS,
  minUsdt: MIN_USDT,
});

async function main() {
  console.log(
    `Bot başladı · ${STRATEGY_LABELS[STRATEGY]} · ${LIVE ? "CANLI İŞLEM" : "kağıt üzerinde (LIVE_TRADING=false)"}` +
      ` · eşik binde ${cfg.minProfitBinde} · borsalar: ${cfg.exchanges.join(", ")}`,
  );
  if (LIVE) for (const id of cfg.exchanges.filter((e) => CCXT_IDS.includes(e))) await getCcxt(id).loadMarkets();
  let lastTradeAt = 0;

  for (;;) {
    try {
      const r = await runScan(cfg);
      const all = r.pairs
        .map((p) => p.results[STRATEGY])
        .filter((o): o is Opportunity => !!o)
        .sort((a, b) => b.netProfitBinde - a.netProfitBinde);
      const best = all.find(
        (o) => o.netProfitBinde >= cfg.minProfitBinde && !o.approximate && CCXT_IDS.includes(o.buyOn) && CCXT_IDS.includes(o.sellOn),
      );

      if (best && Date.now() - lastTradeAt > COOLDOWN_MS) {
        log("opportunity", best);
        await notify(formatOpportunity(best));
        if (LIVE) await execute(best);
        else log("paper_trade", { buyOn: best.buyOn, sellOn: best.sellOn, netProfitTry: best.netProfitTry, netProfitBinde: best.netProfitBinde });
        lastTradeAt = Date.now();
      } else if (all[0]) {
        const o = all[0];
        process.stdout.write(
          `\r${new Date().toLocaleTimeString("tr-TR")} en iyi: ${o.buyOn}→${o.sellOn} binde ${o.netProfitBinde.toFixed(2)}      `,
        );
      }
    } catch (e) {
      log("error", { message: (e as Error).message });
    }
    await sleep(INTERVAL);
  }
}

main();
