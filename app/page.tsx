"use client";

import { useEffect, useRef, useState } from "react";
import type { ScanResult } from "@/lib/scan";

const fmt = (n: number | undefined, d = 4) => (n === undefined || !isFinite(n) ? "—" : n.toFixed(d));
const cell: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid #21262d", textAlign: "right" };
const left: React.CSSProperties = { ...cell, textAlign: "left" };

export default function Page() {
  const [data, setData] = useState<ScanResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [intervalSec, setIntervalSec] = useState(5);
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

  const failed = data?.exchanges.filter((e) => !e.ok) ?? [];
  const ref = data?.config.refSizeUsdt ?? 50000;
  const refLabel = `${ref.toLocaleString("tr-TR")} USDT`;
  const short = (filled: number | undefined) =>
    filled !== undefined && filled < ref ? ` ↓${Math.floor(filled).toLocaleString("tr-TR")}` : "";

  return (
    <main style={{ maxWidth: 1200, margin: "0 auto", padding: 24 }}>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>USDT/TRY Arbitraj Tarayıcı</h1>
      <p style={{ color: "#8b949e", marginTop: 0 }}>
        {data ? `Son tarama: ${new Date(data.at).toLocaleTimeString("tr-TR")}` : "Yükleniyor…"}
        {data && ` · mod: ${data.config.transferMode} · eşik: %${data.config.minProfitPct}`}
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
      <table style={{ borderCollapse: "collapse", width: "100%", fontVariantNumeric: "tabular-nums" }}>
        <thead>
          <tr style={{ color: "#8b949e" }}>
            <th style={left}>Borsa</th>
            <th style={cell}>En iyi alış (bid)</th>
            <th style={cell}>En iyi satış (ask)</th>
            <th style={cell}>Spread %</th>
            <th style={cell}>Ort. alış ({refLabel})</th>
            <th style={cell}>Ort. satış ({refLabel})</th>
            <th style={cell}>Taker %</th>
            <th style={cell}>Gecikme</th>
          </tr>
        </thead>
        <tbody>
          {data?.exchanges.filter((e) => e.ok).map((e) => (
            <tr key={e.exchange}>
              <td style={left}>
                {e.exchange}
                {e.approximate ? " *" : ""}
              </td>
              <td style={cell}>{fmt(e.bestBid)}</td>
              <td style={cell}>{fmt(e.bestAsk)}</td>
              <td style={cell}>{fmt(e.spreadPct, 3)}</td>
              <td style={cell}>
                {fmt(e.avgBuyRef)}
                {short(e.buyDepthUsdt)}
              </td>
              <td style={cell}>
                {fmt(e.avgSellRef)}
                {short(e.sellDepthUsdt)}
              </td>
              <td style={cell}>{(e.takerFee * 100).toFixed(3)}</td>
              <td style={cell}>{e.latencyMs} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ color: "#8b949e", fontSize: 12 }}>
        * sadece ticker (derinlik yok), sonuçlar yaklaşık. ↓N: defterde {refLabel} için yeterli derinlik yok,
        sadece N USDT doldurulabiliyor.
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

      <h2 style={{ fontSize: 16, marginTop: 28 }}>Fırsatlar (her yön için en iyi büyüklük, komisyonlar düşülmüş)</h2>
      <table style={{ borderCollapse: "collapse", width: "100%", fontVariantNumeric: "tabular-nums" }}>
        <thead>
          <tr style={{ color: "#8b949e" }}>
            <th style={left}>Al → Sat</th>
            <th style={cell}>Miktar USDT</th>
            <th style={cell}>Ort. alış</th>
            <th style={cell}>Ort. satış</th>
            <th style={cell}>Ham fark %</th>
            <th style={cell}>Brüt TL</th>
            <th style={cell}>Komisyon TL</th>
            <th style={cell}>Transfer TL</th>
            <th style={cell}>Net TL</th>
            <th style={cell}>Net %</th>
          </tr>
        </thead>
        <tbody>
          {data?.opportunities.map((o) => {
            const good = o.netProfitPct >= (data?.config.minProfitPct ?? Infinity);
            const color = good ? "#3fb950" : o.netProfitTry > 0 ? "#d29922" : "#8b949e";
            return (
              <tr key={o.buyOn + o.sellOn} style={{ color }}>
                <td style={left}>
                  {o.buyOn} → {o.sellOn}
                  {o.approximate ? " *" : ""}
                </td>
                <td style={cell}>
                  {o.sizeUsdt.toFixed(0)}
                  {o.depthLimited ? "↓" : ""}
                </td>
                <td style={cell}>{fmt(o.avgBuyPrice)}</td>
                <td style={cell}>{fmt(o.avgSellPrice)}</td>
                <td style={cell}>{fmt(o.rawSpreadPct, 3)}</td>
                <td style={cell}>{fmt(o.grossProfitTry, 2)}</td>
                <td style={cell}>{fmt(o.feesTry, 2)}</td>
                <td style={cell}>{fmt(o.transferCostTry, 2)}</td>
                <td style={{ ...cell, fontWeight: 600 }}>{fmt(o.netProfitTry, 2)}</td>
                <td style={{ ...cell, fontWeight: 600 }}>{fmt(o.netProfitPct, 3)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p style={{ color: "#8b949e", fontSize: 12 }}>
        Yeşil: eşiğin üstünde · sarı: kârlı ama eşiğin altında · gri: zararlı. ↓ derinlik yetersiz.
      </p>
    </main>
  );
}
