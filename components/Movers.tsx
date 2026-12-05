"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { Mover } from "@/lib/server/overview";
import { TokenLogo } from "./TokenLogo";

const THRESHOLDS: Array<[number, string]> = [[1e5, "≥$100k"], [1e6, "≥$1M"], [1e7, "≥$10M"]];
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${v.toFixed(0)}`);

/** Memecoin gainers and losers over 24 h, side by side, filtered by 24 h volume; a click opens the Token report. */
export function GainersLosers({ movers, asOf }: { movers: Mover[]; asOf?: string | null }) {
  const router = useRouter();
  const [min, setMin] = useState(1e5);
  const pool = useMemo(() => movers.filter((m) => (m.volume ?? 0) >= min && m.h24 !== null), [movers, min]);
  const gainers = [...pool].filter((m) => m.h24! > 0).sort((a, b) => b.h24! - a.h24!).slice(0, 6);
  const losers = [...pool].filter((m) => m.h24! < 0).sort((a, b) => a.h24! - b.h24!).slice(0, 6);
  const label = THRESHOLDS.find(([v]) => v === min)![1];
  const table = (title: string, rows: Mover[]) => (
    <div className="panel" style={{ overflowX: "auto" }}>
      <div className="section-head" style={{ padding: "12px 14px 0", justifyContent: "space-between" }}><b>{title}</b><span className="kicker">n={rows.length}</span></div>
      <table className="table" style={{ fontSize: 13 }}>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id} tabIndex={0} onClick={() => router.push(`/token?coin=${encodeURIComponent(m.id)}`)} onKeyDown={(e) => { if (e.key === "Enter") router.push(`/token?coin=${encodeURIComponent(m.id)}`); }}>
              <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><TokenLogo src={m.image} symbol={m.symbol} size={20} /><b>{m.name}</b><span style={{ color: "var(--dim)", fontSize: 11.5 }}>{m.symbol}</span></span></td>
              <td>{usd(m.marketCap)}</td>
              <td className={m.h24! >= 0 ? "up" : "down"} style={{ fontWeight: 600 }}>{m.h24! >= 0 ? "+" : ""}{m.h24!.toFixed(1)}%</td>
              <td style={{ color: "var(--dim)" }}>vol {usd(m.volume)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--dim)" }}>None with {label} volume.</td></tr>}
        </tbody>
      </table>
    </div>
  );
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div className="section-head"><h2 className="section-title">Top movers</h2><span className="kicker">Memecoins only · 24h{asOf ? ` · as of ${asOf}` : ""}</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="kicker">Min volume</span><div className="seg range-seg">{THRESHOLDS.map(([v, l]) => (<button key={v} data-on={v === min} onClick={() => setMin(v)}>{l}</button>))}</div></div>
      </div>
      {gainers[0] && losers[0] && (
        <p className="section-note" style={{ margin: 0 }}>Among {pool.length} Solana memecoins with {label} volume, {gainers.length ? `${pool.filter((m) => m.h24! > 0).length} rose and ${pool.filter((m) => m.h24! < 0).length} fell in 24 h` : ""}; the widest moves were {gainers[0].symbol} ({gainers[0].h24! >= 0 ? "+" : ""}{gainers[0].h24!.toFixed(1)}%) and {losers[0].symbol} ({losers[0].h24!.toFixed(1)}%).</p>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 16 }}>{table("Gainers", gainers)}{table("Losers", losers)}</div>
      <span className="kpi-sub">CoinGecko category “Solana Meme”, the 150 with the most 24 h volume. Data by CoinGecko API.</span>
    </section>
  );
}
