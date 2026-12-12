import { formatOpportunity, runScan } from "../lib/scan";
import { STRATEGIES, STRATEGY_LABELS } from "../lib/types";

const r = await runScan();
const n = (x: number | undefined, d = 2) => (x === undefined ? undefined : +x.toFixed(d));
console.table(
  r.exchanges.map((e) => ({
    borsa: e.exchange,
    bid: e.bestBid,
    ask: e.bestAsk,
    "maker%": n(e.makerFee * 100, 3),
    "taker%": n(e.takerFee * 100, 3),
    ms: e.latencyMs,
    durum: e.ok ? "OK" : e.error,
  })),
);
console.log(`\nNet kâr binde (‰), hacim: ${r.config.tradeSizesUsdt.join(", ")} USDT`);
console.table(
  r.pairs.map((p) =>
    Object.fromEntries([
      ["yön", `${p.buyOn} → ${p.sellOn}`],
      ...STRATEGIES.map((s) => [STRATEGY_LABELS[s], n(p.results[s]?.netProfitBinde)]),
    ]),
  ),
);
for (const o of r.profitable) console.log("\n" + formatOpportunity(o));
