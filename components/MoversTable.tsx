"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { Mover } from "@/lib/server/overview";
import { TokenLogo } from "./TokenLogo";
import { Info } from "./Tooltip";

const THRESHOLDS: Array<[number, string]> = [[1e5, "$100k+"], [1e6, "$1M+"], [1e7, "$10M+"]];
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${v.toFixed(0)}`);
const price = (v: number) => (v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(4)}` : `$${v.toPrecision(3)}`);
const pct = (v: number | null) => (v === null ? <span style={{ color: "var(--dim)" }}>–</span> : <span className={v >= 0 ? "up" : "down"}>{v >= 0 ? "+" : ""}{v.toFixed(1)}%</span>);

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values);
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * 110).toFixed(1)},${(26 - ((v - lo) / (hi - lo || 1)) * 24).toFixed(1)}`).join("");
  return <svg width="110" height="28" aria-hidden><path d={d} fill="none" stroke={values.at(-1)! >= values[0] ? "var(--up)" : "var(--down)"} strokeWidth={1.5} /></svg>;
}

/** Today's top memecoin movers by 24 h change, filtered by 24 h volume; a click opens the Token report. */
export function MoversTable({ movers, asOf }: { movers: Mover[]; asOf?: string | null }) {
  const router = useRouter();
  const [min, setMin] = useState(1e5);
  const rows = useMemo(() => movers.filter((m) => (m.volume ?? 0) >= min && m.h24 !== null).sort((a, b) => Math.abs(b.h24!) - Math.abs(a.h24!)).slice(0, 10), [movers, min]);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div className="section-head"><h2 className="section-title">Today on Solana</h2><Info text="Solana memecoins (CoinGecko category “Solana Meme”): the 10 largest 24 h moves among those with at least the chosen 24 h volume, updated every 5 minutes. A click opens the Token report." /><span className="kicker">Top movers · memecoins{asOf ? ` · as of ${asOf}` : ""}</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div className="seg" aria-label="Minimum 24 h volume">{THRESHOLDS.map(([v, l]) => (<button key={v} data-on={v === min} onClick={() => setMin(v)}>{l}</button>))}</div>
          <a href="/highlights" className="section-note" style={{ fontWeight: 600, color: "var(--text)" }}>View highlights →</a>
        </div>
      </div>
      <div className="panel" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>#</th><th>Token</th><th>Price</th><th>1h</th><th>24h</th><th>7d</th><th>24h volume</th><th>Market cap</th><th>Last 7 days</th></tr></thead>
          <tbody>
            {rows.map((m, i) => (
              <tr key={m.id} onClick={() => router.push(`/token?coin=${encodeURIComponent(m.id)}`)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") router.push(`/token?coin=${encodeURIComponent(m.id)}`); }}>
                <td style={{ color: "var(--dim)" }}>{i + 1}.</td>
                <td><span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}><TokenLogo src={m.image} symbol={m.symbol} size={22} /><b>{m.name}</b><span style={{ color: "var(--dim)", fontSize: 12 }}>{m.symbol}</span></span></td>
                <td style={{ fontWeight: 600 }}>{price(m.price)}</td>
                <td>{pct(m.h1)}</td><td>{pct(m.h24)}</td><td>{pct(m.d7)}</td>
                <td>{usd(m.volume)}</td><td>{usd(m.marketCap)}</td>
                <td><Spark values={m.spark} /></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} style={{ textAlign: "center", color: "var(--dim)" }}>No memecoin above this volume right now.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
