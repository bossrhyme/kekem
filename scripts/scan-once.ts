import { formatOpportunity, runScan } from "../lib/scan";

const r = await runScan();
console.table(
  r.exchanges.map((e) => ({
    borsa: e.exchange,
    bid: e.bestBid,
    ask: e.bestAsk,
    "taker%": +(e.takerFee * 100).toFixed(3),
    ms: e.latencyMs,
    durum: e.ok ? "OK" : e.error,
  })),
);
console.table(
  r.opportunities.map((o) => ({
    yön: `${o.buyOn} → ${o.sellOn}`,
    usdt: +o.sizeUsdt.toFixed(0),
    alış: +o.avgBuyPrice.toFixed(4),
    satış: +o.avgSellPrice.toFixed(4),
    "net TL": +o.netProfitTry.toFixed(2),
    "net %": +o.netProfitPct.toFixed(3),
  })),
);
for (const o of r.profitable) console.log("\n" + formatOpportunity(o));
