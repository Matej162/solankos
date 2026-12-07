"use client";
import { LaunchpadLabel } from "@/components/LaunchpadMark";
import { useState } from "react";
import { launchpadName, LAUNCHPADS } from "@/lib/launchpads";
import { SurvivalChart, type Curve } from "./SurvivalChart";
import { Tooltip } from "./Tooltip";
import { MIN_ALIVE, tooFew } from "@/lib/core/best";

/** Curves with the "% of sampled / % of ever alive" switch. */
export function SurvivalPanel({ curves }: { curves: Curve[] }) {
  const [mode, setMode] = useState<"launched" | "alive">("launched");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <div className="seg range-seg">
          <button data-on={mode === "launched"} onClick={() => setMode("launched")}>% of sampled</button>
          <button data-on={mode === "alive"} onClick={() => setMode("alive")}>% of ever alive</button>
        </div>
      </div>
      <SurvivalChart curves={curves} mode={mode} />
    </div>
  );
}

/** Time of death of tokens that ever had a real market and died: share per age bin, or cumulative. */
export function KillZoneChart({ bins, deaths, floorMinutes, observed }: { bins: Array<{ label: string; k: number; share?: number; belowFloor?: boolean; partlyBelowFloor?: boolean; tooFew?: boolean; aliveAtStart?: number }>; deaths: number; floorMinutes?: number; observed?: string }) {
  const [cumulative, setCumulative] = useState(false);
  /* weighted share per bin when the cache has it, else the count share */
  const own = bins.map((b) => b.share ?? (deaths ? b.k / deaths : 0));
  const totals = own.map((_, i) => own.slice(0, i + 1).reduce((s, x) => s + x, 0));
  const values = bins.map((b, i) => ({ ...b, share: cumulative ? totals[i] : own[i] }));
  const max = Math.max(...values.map((v) => v.share), 0.01);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <div className="seg range-seg"><button data-on={!cumulative} onClick={() => setCumulative(false)}>Share</button><button data-on={cumulative} onClick={() => setCumulative(true)}>Cumulative</button></div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))`, gap: 2, alignItems: "end", height: 180, borderBottom: "1px solid var(--line)" }} role="img" aria-label="Time of death histogram">
        {values.map((v) => (
          <Tooltip key={v.label} text={v.tooFew ? <>{v.label}: {tooFew(v.aliveAtStart ?? 0)}{observed ? `; ${observed}` : ""}</> : v.belowFloor ? <>{v.label}: below the measurement floor (about {floorMinutes} min): a death this early cannot be seen</> : <>{v.label}: {(v.share * 100).toFixed(1)}% {cumulative ? "dead by then" : "of observed deaths"} ({cumulative ? values.slice(0, values.indexOf(v) + 1).reduce((s, x) => s + x.k, 0) : v.k} tokens){v.partlyBelowFloor ? `; partly below the measurement floor (about ${floorMinutes} min)` : ""}</>}>
            {v.tooFew
              ? <div tabIndex={0} style={{ width: "100%", height: 176, border: "1px dashed var(--line)", borderBottom: 0, borderRadius: "4px 4px 0 0", display: "flex", alignItems: "flex-end", justifyContent: "center" }}><span className="mono" style={{ fontSize: 9, color: "var(--dim)", writingMode: "vertical-rl", paddingBottom: 6 }}>not yet</span></div>
              : v.belowFloor
              ? <div tabIndex={0} style={{ width: "100%", height: 176, background: "repeating-linear-gradient(135deg, var(--chip) 0 4px, transparent 4px 8px)", borderRadius: "4px 4px 0 0", display: "flex", alignItems: "flex-end", justifyContent: "center" }}><span className="mono" style={{ fontSize: 9, color: "var(--dim)", writingMode: "vertical-rl", paddingBottom: 6 }}>below floor</span></div>
              : <div tabIndex={0} style={{ width: "100%", height: Math.max(2, (v.share / max) * 176), background: "var(--acc)", borderRadius: "4px 4px 0 0", opacity: v.partlyBelowFloor ? 0.55 : 0.85 }} />}
          </Tooltip>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))`, gap: 2 }}>
        {values.map((v) => (<span key={v.label} className="chart-axis mono" style={{ fontSize: 10, color: "var(--dim)", textAlign: "center" }}>{v.label}</span>))}
      </div>
      {floorMinutes ? <span className="kpi-sub">Hatched: below the measurement floor (a token needs {floorMinutes} traded minutes to count as alive), not “no deaths”. Faded: partly below it. Dashed “not yet”: fewer than {MIN_ALIVE} tokens alive at that age{observed ? ` (${observed})` : ""}. Shares weighted by launches.</span> : null}
    </div>
  );
}

type Pt = { survival: number; atRisk: number };
type FunnelRow = {
  launchpad: string; sampled: number; launchesPerDay: number | null;
  everTraded: { k: number; n: number; share?: number }; everAlive: { k: number; n: number; share?: number }; afterGraduation?: boolean;
  /* null: fewer than MIN_ALIVE tokens alive at that age (aliveSoFar has how many) */
  alive1h: Pt | null; alive24h: Pt | null; alive7d: Pt | null; aliveSoFar?: Record<number, number>;
  graduated: { k: number; n: number; share?: number } | null;
};
const shareOf = (x: { k: number; n: number; share?: number }) => x.share ?? x.k / x.n;

/** The token life funnel for one launchpad (shares of the sample; graduation shown separately, it is not a stage). */
export function Funnel({ rows }: { rows: FunnelRow[] }) {
  const [id, setId] = useState("pump-fun");
  const r = rows.find((x) => x.launchpad === id) ?? rows[0];
  if (!r) return null;
  const stages = [
    { label: "Sampled", share: 1, n: r.sampled, note: r.afterGraduation ? "graduated pump.fun tokens, clock from graduation" : `of ~${r.launchesPerDay ? Math.round(r.launchesPerDay).toLocaleString("en-US") : "?"} launches indexed a day` },
    { label: "Ever traded", share: shareOf(r.everTraded), n: r.everTraded.k, note: "at least one trade" },
    { label: "Ever alive", share: shareOf(r.everAlive), n: r.everAlive.k, note: "met the definition once" },
    ...([[1, r.alive1h, "Alive at 1 h"], [24, r.alive24h, "Alive at 24 h"], [168, r.alive7d, "Alive at 7 d"]] as const).map(([h, p, label]) =>
      p ? { label, share: p.survival, n: p.atRisk, note: "Kaplan–Meier" } : { label, share: null, n: r.aliveSoFar?.[h] ?? 0, note: tooFew(r.aliveSoFar?.[h] ?? 0) }),
  ];
  const fmt = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
  const oneIn = (v: number) => (v > 0 && v < 1 ? `1 in ${Math.round(1 / v).toLocaleString("en-US")}` : v === 0 ? "none" : "all");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="seg range-seg" style={{ flexWrap: "wrap", alignSelf: "flex-start" }}>
        {LAUNCHPADS.filter((l) => rows.some((x) => x.launchpad === l.id)).map((l) => (<button key={l.id} data-on={l.id === id} onClick={() => setId(l.id)}><LaunchpadLabel id={l.id} name={l.id === "pumpswap" ? "PumpSwap (after graduation)" : l.name} size={13} /></button>))}
      </div>
      <p className="section-note" style={{ margin: 0 }}>
        Of {r.sampled.toLocaleString("en-US")} sampled {launchpadName(r.launchpad)} {r.afterGraduation ? "pools (graduated pump.fun tokens, counted from graduation)" : "tokens"}, {oneIn(shareOf(r.everAlive))} ever had a real market{r.alive24h ? `, ${oneIn(r.alive24h.survival)} was alive after a day` : `; too few are observed alive at a day yet (${r.aliveSoFar?.[24] ?? 0} so far)`}{r.alive7d ? ` and ${oneIn(r.alive7d.survival)} after a week` : ""}.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {stages.map((s) => (
          <div key={s.label} style={{ display: "grid", gridTemplateColumns: "110px 1fr 70px", gap: 10, alignItems: "center", fontSize: 13 }}>
            <span>{s.label}</span>
            <div style={{ height: 22, borderRadius: 5, background: "var(--chip)", position: "relative" }}>
              {s.share !== null && <div style={{ width: `${Math.max(0.8, Math.sqrt(s.share) * 100)}%`, height: "100%", borderRadius: 5, background: "var(--sol-gradient)", opacity: 0.85 }} />}
              <span className="mono" style={{ position: "absolute", left: 8, top: 4, fontSize: 11, color: "var(--text)" }}>n={s.n.toLocaleString("en-US")} · {s.note}</span>
            </div>
            <b style={{ textAlign: "right" }}>{s.share !== null ? fmt(s.share) : "–"}</b>
          </div>
        ))}
      </div>
      <div className="kpi-sub">
        Bar length on a square-root scale so small shares stay visible. Shares weighted by launches per capture day. Graduated {r.graduated ? `${r.graduated.k} of ${r.graduated.n} (${fmt(shareOf(r.graduated))})` : "– (PumpSwap pools are graduated tokens)"}: not a stage, a graduated token can be dead and a live one need not graduate.
      </div>
    </div>
  );
}
