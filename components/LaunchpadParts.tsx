"use client";
import { useState } from "react";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { SurvivalChart, type Curve } from "./SurvivalChart";
import { MIN_ALIVE } from "@/lib/core/best";

type Row = {
  launchpad: string; sampled: number; launchesPerDay: number | null; everAlivePct: number; medianAliveHours: number | null;
  /* null: fewer than MIN_ALIVE tokens alive at 24 h (aliveSoFar[24] of them) */
  alive24h: { survival: number; atRisk: number } | null; aliveSoFar?: Record<number, number>; graduated: { k: number; n: number; share?: number } | null;
};
const hrs = (h: number | null) => (h === null ? "–" : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);

/** League table; a click on a row shows that launchpad's survival curve against all launches (weighted, no PumpSwap). */
export function League({ rows, curves, all, indexed }: { rows: Row[]; curves: Curve[]; all: Curve; indexed: number }) {
  const [sel, setSel] = useState(rows[0]?.launchpad ?? "pump-fun");
  const curve = curves.find((c) => c.launchpad === sel);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ overflowX: "auto" }}>
        <table className="table" style={{ fontSize: 13 }}>
          <thead><tr><th>Launchpad</th><th>Sampled</th><th>Indexed / day</th><th>Ever alive</th><th>Alive 24h</th><th>Median lifetime*</th><th>Graduated · read ≥ 24 h†</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.launchpad} onClick={() => setSel(r.launchpad)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") setSel(r.launchpad); }} style={{ background: r.launchpad === sel ? "var(--chip)" : undefined }} aria-selected={r.launchpad === sel}>
                <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: launchpadColor(r.launchpad) }} /><b>{launchpadName(r.launchpad)}</b>{r.launchpad === "pumpswap" && <span style={{ color: "var(--dim)", fontSize: 11.5 }}>after graduation, not ranked</span>}</span></td>
                <td style={{ textAlign: "right" }}>{r.sampled.toLocaleString("en-US")}</td>
                <td>{r.launchesPerDay ? `~${Math.round(r.launchesPerDay).toLocaleString("en-US")}` : "–"}</td>
                <td>{r.everAlivePct.toFixed(1)}%</td>
                <td>{r.alive24h ? <>{pct(r.alive24h.survival)} <span style={{ color: "var(--dim)", fontSize: 11 }}>/{r.alive24h.atRisk}</span></> : <span title={`too few tokens observed this long yet (${r.aliveSoFar?.[24] ?? 0} so far)`}>– <span style={{ color: "var(--dim)", fontSize: 11 }}>({r.aliveSoFar?.[24] ?? 0} so far)</span></span>}</td>
                <td>{hrs(r.medianAliveHours)}</td>
                <td>{r.graduated ? `${pct(r.graduated.share ?? r.graduated.k / Math.max(1, r.graduated.n))} (${r.graduated.k}/${r.graduated.n})` : "–"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr style={{ cursor: "default" }}><td style={{ color: "var(--dim)" }}>Launches indexed / day</td><td /><td>~{Math.round(indexed).toLocaleString("en-US")}</td><td colSpan={4} style={{ textAlign: "left", color: "var(--dim)", fontSize: 11.5 }}>mean of the daily captures, PumpSwap not counted</td></tr></tfoot>
        </table>
      </div>
      <span className="kpi-sub">* Median lifetime: among tokens that ever had a real market, the age by which half were dead (Kaplan–Meier, tokens still alive count as alive), the same measure as on Survival. Alive 24h: Kaplan–Meier, after the slash the tokens still observed and alive; “–” when fewer than {MIN_ALIVE} are (how many so far in brackets), and the median likewise. Shares weighted by launches per capture day. † Graduated: weighted share among the sampled tokens whose graduation status was read at 24 h or older (k/n after it); the Graduation theater table below counts every sampled token, read at any age, unweighted, so its numbers differ. PumpSwap pools are graduated pump.fun tokens counted from graduation, so they are not compared with launchpads.</span>
      {curve && (
        <div className="panel-pad" style={{ border: "1px solid var(--line)", borderRadius: "var(--radius-md)", display: "flex", flexDirection: "column", gap: 8 }}>
          <b>{launchpadName(sel)}{sel === "pumpswap" ? " (after graduation)" : ""} vs all launches (weighted)</b>
          <SurvivalChart curves={[curve, { ...all, launchpad: "all" }]} height={260} />
        </div>
      )}
    </div>
  );
}

type Dot = { launchpad: string; reserve: number };
/** Liquidity of each graduate's new pool, log scale, one row per launchpad, tick = median. */
export function GraduationTheater({ dots }: { dots: Dot[] }) {
  const lps = [...new Set(dots.map((d) => d.launchpad))];
  const lo = 0.01, hi = 1e6;
  /* rounded: server and browser differ in the last digit of log10 (hydration) */
  const x = (v: number) => Math.round((4 + (Math.log10(Math.max(lo, v) / lo) / Math.log10(hi / lo)) * 92) * 100) / 100;
  const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const fmt = (v: number) => (v < 1 ? `$${v.toFixed(2)}` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(0)}`);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {lps.map((lp) => {
        const values = dots.filter((d) => d.launchpad === lp).map((d) => d.reserve);
        const m = median(values);
        return (
          <div key={lp} style={{ display: "grid", gridTemplateColumns: "170px 1fr 110px", gap: 10, alignItems: "center" }}>
            <span style={{ fontSize: 13 }}><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: launchpadColor(lp), marginRight: 8 }} />{launchpadName(lp)} <span className="mono" style={{ color: "var(--dim)", fontSize: 11 }}>n={values.length}</span></span>
            <svg viewBox="0 0 100 10" preserveAspectRatio="none" style={{ width: "100%", height: 22 }} role="img" aria-label={`${launchpadName(lp)}: median ${fmt(m)}`}>
              <line x1="0" x2="100" y1="5" y2="5" stroke="var(--grid)" strokeWidth="0.3" />
              {values.map((v, i) => (<circle key={i} cx={x(v)} cy={5 + ((i * 37) % 7) - 3} r="0.9" fill={launchpadColor(lp)} opacity="0.75"><title>{fmt(v)}</title></circle>))}
              <line x1={x(m)} x2={x(m)} y1="0" y2="10" stroke="var(--text)" strokeWidth="0.5" />
            </svg>
            <span className="mono" style={{ fontSize: 12, textAlign: "right" }}>median {fmt(m)}</span>
          </div>
        );
      })}
      <div style={{ display: "grid", gridTemplateColumns: "170px 1fr 110px", gap: 10 }}>
        <span />
        <div style={{ position: "relative", height: 14 }}>
          {[0.01, 1, 100, 1e4, 1e6].map((v) => (<span key={v} className="mono" style={{ position: "absolute", left: `${x(v)}%`, transform: "translateX(-50%)", fontSize: 10, color: "var(--dim)" }}>{v < 1 ? "≤1¢" : fmt(v)}</span>))}
        </div>
      </div>
    </div>
  );
}
