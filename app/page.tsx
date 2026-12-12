"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ScanResult } from "@/lib/scan";
import { STRATEGIES, STRATEGY_LABELS, type Opportunity, type Strategy } from "@/lib/types";

const fmt = (n: number | undefined, d = 4) => (n === undefined || !isFinite(n) ? "—" : n.toFixed(d));
const tl = (n: number | undefined) =>
  n === undefined || !isFinite(n) ? "—" : n.toLocaleString("tr-TR", { maximumFractionDigits: 0 });
const usdt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 0 });

const cell: React.CSSProperties = {
  padding: "6px 10px",
  borderBottom: "1px solid #21262d",
  textAlign: "right",
  whiteSpace: "nowrap",
};
const left: React.CSSProperties = { ...cell, textAlign: "left" };
const tableStyle: React.CSSProperties = { borderCollapse: "collapse", width: "100%", fontVariantNumeric: "tabular-nums" };

function colorFor(o: Opportunity | undefined, min: number) {
  if (!o) return "#8b949e";
  if (o.netProfitBinde >= min) return "#3fb950";
  if (o.netProfitTry > 0) return "#d29922";
  return "#8b949e";
}

export default function Page() {
  const [data, setData] = useState<ScanResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [intervalSec, setIntervalSec] = useState(5);
  const [strategy, setStrategy] = useState<Strategy>("maker");
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const r = await fetch("/api/scan", { cache: "no-store" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = (await r.json()) as ScanResult;
        if (alive) {
          setData(j);
          setErr(null);
        }
      } catch (e) {
        if (alive) setErr((e as Error).message);
      } finally {
        busy.current = false;
      }
    };
    tick();
    const id = setInterval(tick, intervalSec * 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [intervalSec]);

  const ok = data?.exchanges.filter((e) => e.ok) ?? [];
  const failed = data?.exchanges.filter((e) => !e.ok) ?? [];
  const min = data?.config.minProfitBinde ?? Infinity;
  const ref = data?.config.refSizeUsdt ?? 1_000_000;
  const size = data?.config.tradeSizesUsdt.length === 1 ? data.config.tradeSizesUsdt[0] : undefined;
  const sizeLabel = size ? `${usdt(size)} USDT` : "en iyi büyüklük";
  const short = (filled: number | undefined) =>
    filled !== undefined && filled < ref ? ` ↓${usdt(Math.floor(filled))}` : "";

  const sortedPairs = useMemo(
    () =>
      [...(data?.pairs ?? [])].sort(
        (a, b) => (b.results[strategy]?.netProfitBinde ?? -Infinity) - (a.results[strategy]?.netProfitBinde ?? -Infinity),
      ),
    [data, strategy],
  );
  const matrix = useMemo(() => {
    const m = new Map<string, Opportunity | undefined>();
    for (const p of data?.pairs ?? []) m.set(`${p.buyOn}>${p.sellOn}`, p.results[strategy]);
    return m;
  }, [data, strategy]);
  const names = ok.map((e) => e.exchange);

  return (
    <main style={{ maxWidth: 1280, margin: "0 auto", padding: 24 }}>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>USDT/TRY Arbitraj Tarayıcı</h1>
      <p style={{ color: "#8b949e", marginTop: 0 }}>
        {data ? `Son tarama: ${new Date(data.at).toLocaleTimeString("tr-TR")}` : "Yükleniyor…"}
        {data && ` · hacim: ${sizeLabel} · eşik: binde ${min} · mod: ${data.config.transferMode}`}
        {" · yenileme "}
        <select
          value={intervalSec}
          onChange={(e) => setIntervalSec(Number(e.target.value))}
          style={{ background: "#161b22", color: "#e6edf3", border: "1px solid #30363d" }}
        >
          {[3, 5, 10, 30].map((s) => (
            <option key={s} value={s}>
              {s} sn
            </option>
          ))}
        </select>
        {err && <span style={{ color: "#f85149" }}> · hata: {err}</span>}
      </p>

      <h2 style={{ fontSize: 16 }}>Borsalar</h2>
      <table style={tableStyle}>
        <thead>
          <tr style={{ color: "#8b949e" }}>
            <th style={left}>Borsa</th>
            <th style={cell}>En iyi alış (bid)</th>
            <th style={cell}>En iyi satış (ask)</th>
            <th style={cell}>Spread ‰</th>
            <th style={cell}>Piyasa al ort. ({usdt(ref)})</th>
            <th style={cell}>Piyasa sat ort. ({usdt(ref)})</th>
            <th style={cell}>Maker %</th>
            <th style={cell}>Taker %</th>
            <th style={cell}>Gecikme</th>
          </tr>
        </thead>
        <tbody>
          {ok.map((e) => (
            <tr key={e.exchange}>
              <td style={left}>
                {e.exchange}
                {e.approximate ? " *" : ""}
              </td>
              <td style={cell}>{fmt(e.bestBid)}</td>
              <td style={cell}>{fmt(e.bestAsk)}</td>
              <td style={cell}>{fmt(e.spreadBinde, 2)}</td>
              <td style={cell}>
                {fmt(e.avgBuyRef)}
                {short(e.buyDepthUsdt)}
              </td>
              <td style={cell}>
                {fmt(e.avgSellRef)}
                {short(e.sellDepthUsdt)}
              </td>
              <td style={cell}>{(e.makerFee * 100).toFixed(3)}</td>
              <td style={cell}>{(e.takerFee * 100).toFixed(3)}</td>
              <td style={cell}>{e.latencyMs} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ color: "#8b949e", fontSize: 12, marginBottom: 4 }}>
        * sadece ticker (derinlik yok), sonuçlar yaklaşık. ↓N: defter {usdt(ref)} USDT'ye yetmiyor, sadece N USDT
        doluyor.
      </p>
      {failed.length > 0 && (
        <details style={{ color: "#8b949e", fontSize: 12 }}>
          <summary style={{ cursor: "pointer" }}>Veri alınamayan borsalar gizlendi ({failed.length})</summary>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {failed.map((e) => (
              <li key={e.exchange}>
                {e.exchange}: {e.error}
              </li>
            ))}
          </ul>
        </details>
      )}

      <h2 style={{ fontSize: 16, marginTop: 28, marginBottom: 8 }}>Yöntem</h2>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {STRATEGIES.map((s) => (
          <button
            key={s}
            onClick={() => setStrategy(s)}
            style={{
              padding: "6px 12px",
              borderRadius: 6,
              border: "1px solid #30363d",
              background: s === strategy ? "#1f6feb" : "#161b22",
              color: "#e6edf3",
              cursor: "pointer",
            }}
          >
            {STRATEGY_LABELS[s]}
          </button>
        ))}
      </div>
      <p style={{ color: "#8b949e", fontSize: 12 }}>
        Limit al = A'nın en iyi alış fiyatına bekleyen emir yazılır (maker komisyonu). Limit sat = B'nin en iyi satış
        fiyatına yazılır. Piyasa = defterdeki karşı emirlerle anında dolar (taker komisyonu, {sizeLabel} için defterde
        ilerlenir). Limit emirlerin dolacağı garanti değildir.
      </p>

      <h2 style={{ fontSize: 16, marginTop: 20 }}>
        Net kâr binde (‰) · {STRATEGY_LABELS[strategy]} · {sizeLabel}
      </h2>
      <div style={{ overflowX: "auto" }}>
        <table style={tableStyle}>
          <thead>
            <tr style={{ color: "#8b949e" }}>
              <th style={left}>Al ↓ / Sat →</th>
              {names.map((n) => (
                <th key={n} style={cell}>
                  {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {names.map((b) => (
              <tr key={b}>
                <td style={{ ...left, color: "#8b949e" }}>{b}</td>
                {names.map((s) => {
                  const o = b === s ? undefined : matrix.get(`${b}>${s}`);
                  return (
                    <td
                      key={s}
                      style={{ ...cell, color: colorFor(o, min), fontWeight: o && o.netProfitBinde >= min ? 700 : 400 }}
                      title={o ? `${tl(o.netProfitTry)} TL` : undefined}
                    >
                      {b === s ? "·" : o ? fmt(o.netProfitBinde, 2) : "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 style={{ fontSize: 16, marginTop: 28 }}>Çiftler (seçili yönteme göre sıralı)</h2>
      <div style={{ overflowX: "auto" }}>
        <table style={tableStyle}>
          <thead>
            <tr style={{ color: "#8b949e" }}>
              <th style={left}>Al → Sat</th>
              <th style={cell}>Alış fiyatı</th>
              <th style={cell}>Satış fiyatı</th>
              <th style={cell}>Miktar</th>
              <th style={cell}>Komisyon TL</th>
              <th style={cell}>Net TL</th>
              {STRATEGIES.map((s) => (
                <th key={s} style={{ ...cell, color: s === strategy ? "#e6edf3" : "#8b949e" }}>
                  {STRATEGY_LABELS[s]} ‰
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedPairs.map((p) => {
              const o = p.results[strategy];
              return (
                <tr key={p.buyOn + p.sellOn}>
                  <td style={{ ...left, color: colorFor(o, min) }}>
                    {p.buyOn} → {p.sellOn}
                    {o?.approximate ? " *" : ""}
                  </td>
                  <td style={cell} title={o?.buyIsMaker ? `Kuyrukta önünüzde ${usdt(o.buyQueueUsdt ?? 0)} USDT` : undefined}>
                    {fmt(o?.avgBuyPrice)}
                    {o?.buyIsMaker ? " L" : ""}
                  </td>
                  <td style={cell} title={o?.sellIsMaker ? `Kuyrukta önünüzde ${usdt(o.sellQueueUsdt ?? 0)} USDT` : undefined}>
                    {fmt(o?.avgSellPrice)}
                    {o?.sellIsMaker ? " L" : ""}
                  </td>
                  <td style={cell}>
                    {o ? usdt(o.sizeUsdt) : "—"}
                    {o?.depthLimited ? "↓" : ""}
                  </td>
                  <td style={cell}>{tl(o?.feesTry)}</td>
                  <td style={{ ...cell, fontWeight: 600, color: colorFor(o, min) }}>{tl(o?.netProfitTry)}</td>
                  {STRATEGIES.map((s) => {
                    const x = p.results[s];
                    return (
                      <td key={s} style={{ ...cell, color: colorFor(x, min), fontWeight: s === strategy ? 700 : 400 }}>
                        {fmt(x?.netProfitBinde, 2)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p style={{ color: "#8b949e", fontSize: 12 }}>
        Yeşil: eşiğin üstünde · sarı: kârlı ama eşiğin altında · gri: zararlı. L: limit (bekleyen) emir fiyatı; üstüne
        gelince kuyrukta önünüzdeki miktar görünür. ↓ defter yetmedi.
      </p>
    </main>
  );
}
