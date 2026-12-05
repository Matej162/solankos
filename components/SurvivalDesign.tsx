"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { MIN_ALIVE, tooFew } from "@/lib/core/best";

/*
 * Survival page parts after Design's "SP Survival" (5 December 2026): the look is Design's, every number ours.
 */

type Point = { hours: number; survival: number; atRisk: number; backing?: { alive: number } };
export type DCurve = { launchpad: string; pools: number; everAlivePct: number; points: Point[]; aliveSoFar?: Record<number, number> };

/* standard horizons; a point only where the curve has one (MIN_ALIVE alive, lib/core/best.ts) */
const HORIZONS = [1, 6, 24, 72, 168, 336];
const label = (h: number) => (h < 24 ? `${h}h` : h % 24 === 0 && h < 168 ? (h === 24 ? "24h" : `${h / 24}d`) : `${h / 24}d`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
const name = (id: string) => (id === "pumpswap" ? "PumpSwap (graduated pump.fun)" : launchpadName(id));

/** Curves by launchpad: points on the standard horizons, chips under the chart, range buttons for horizons the data has. */
export function SurvivalCurves({ curves }: { curves: DCurve[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);
  const [mode, setMode] = useState<"launched" | "alive">("launched");
  const [hover, setHover] = useState<number | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 1100));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pts = (c: DCurve) => HORIZONS.map((h) => c.points.find((p) => p.hours === h)).filter((p): p is Point => !!p);
  const maxHour = Math.max(1, ...curves.flatMap((c) => pts(c).map((p) => p.hours)));
  /* range buttons: only horizons some curve already reaches */
  const ranges = [24, 72, 168, 336].filter((h) => h <= maxHour);
  const [range, setRange] = useState<number>(ranges.at(-1) ?? maxHour);
  const end = Math.max(6, ranges.includes(range) ? range : maxHour);
  const hs = HORIZONS.filter((h) => h <= end);
  const value = (c: DCurve, p: Point) => (mode === "alive" ? (c.everAlivePct > 0 ? p.survival / (c.everAlivePct / 100) : 0) : p.survival);
  const shown = curves.filter((c) => !hidden.includes(c.launchpad) && pts(c).length);
  const max = Math.max(0.02, ...shown.flatMap((c) => pts(c).filter((p) => p.hours <= end).map((p) => Math.min(1, value(c, p)))));
  const step = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25].find((s) => max / s <= 6) ?? 0.25;
  const top = Math.min(1, Math.ceil(max / step) * step);
  const H = 380, pad = { l: 44, r: 18, t: 14, b: 26 };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const x = (h: number) => r1(pad.l + (Math.log(h) / Math.log(end)) * (width - pad.l - pad.r));
  const y = (v: number) => r1(pad.t + (1 - Math.min(v, top) / top) * (H - pad.t - pad.b));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
  const hx = hover !== null ? hs[hover] : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
        <div className="dz-seg"><button data-on={mode === "launched"} onClick={() => setMode("launched")}>% of launched</button><button data-on={mode === "alive"} onClick={() => setMode("alive")}>% of ever alive</button></div>
        {ranges.length > 1 && <div className="dz-seg">{ranges.map((h) => (<button key={h} data-on={end === h} onClick={() => setRange(h)}>{label(h).toUpperCase()}</button>))}</div>}
      </div>
      <div ref={ref} style={{ position: "relative" }}>
        <svg className="chart-svg" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label="Survival curves by launchpad"
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * width; let b = 0; hs.forEach((h, i) => { if (Math.abs(x(h) - px) < Math.abs(x(hs[b]) - px)) b = i; }); setHover(b); }}
          onMouseLeave={() => setHover(null)}>
          {ticks.map((v) => (<g key={v}><line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text className="chart-axis" x={pad.l - 10} y={y(v) + 3.5} textAnchor="end">{(v * 100).toFixed(step < 0.01 ? 1 : 0)}%</text></g>))}
          {hs.map((h) => (<text key={h} className="chart-axis" x={x(h)} y={H - 6} textAnchor={h === 1 ? "start" : h === end ? "end" : "middle"}>{label(h)}</text>))}
          {shown.map((c) => {
            const p = pts(c).filter((q) => q.hours <= end);
            const last = pts(c).at(-1)!;
            return (
              <g key={c.launchpad}>
                {p.length > 1 && <path d={p.map((q, i) => `${i ? "L" : "M"}${x(q.hours)},${y(Math.min(1, value(c, q)))}`).join("")} fill="none" stroke={launchpadColor(c.launchpad)} strokeWidth={2} strokeLinejoin="round" />}
                {p.map((q) => <circle key={q.hours} cx={x(q.hours)} cy={y(Math.min(1, value(c, q)))} r={q === last ? 4.5 : 3.5} fill={q === last ? "var(--panel)" : launchpadColor(c.launchpad)} stroke={launchpadColor(c.launchpad)} strokeWidth={q === last ? 2 : 0} />)}
              </g>
            );
          })}
          {hx !== null && <line x1={x(hx)} x2={x(hx)} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeDasharray="3 3" />}
        </svg>
        {hx !== null && (
          <div className="chart-tip" style={{ left: `${(x(hx) / width) * 100}%`, top: 10, transform: "translate(-50%, 0)" }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{label(hx)} after launch</div>
            {shown.map((c) => { const p = c.points.find((q) => q.hours === hx); const last = pts(c).at(-1); return (<div key={c.launchpad} style={{ display: "flex", gap: 12, justifyContent: "space-between" }}><span><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: launchpadColor(c.launchpad), marginRight: 6 }} />{name(c.launchpad)}</span><span>{p ? `${pct(Math.min(1, value(c, p)))} · ${p.backing?.alive ?? p.atRisk} alive` : last && hx > last.hours ? "observed so far: ends earlier" : "–"}</span></div>); })}
          </div>
        )}
      </div>
      <div className="dz-chips">
        {curves.map((c) => {
          const none = !pts(c).length;
          return (
            <button key={c.launchpad} className="dz-chip" data-off={none || hidden.includes(c.launchpad)} disabled={none} title={none ? `Fewer than ${MIN_ALIVE} sampled tokens alive at 1 h yet (${c.aliveSoFar?.[1] ?? 0} so far)` : undefined}
              onClick={() => setHidden((h) => (h.includes(c.launchpad) ? h.filter((x) => x !== c.launchpad) : [...h, c.launchpad]))} aria-pressed={!hidden.includes(c.launchpad)}>
              <span style={{ width: 12, height: 3, borderRadius: 2, background: launchpadColor(c.launchpad) }} />
              <b>{name(c.launchpad)}</b><span className="mono">n={c.pools.toLocaleString("en-US")}</span>
              {none && <span className="dz-chip-why">fewer than {MIN_ALIVE} alive at 1 h yet</span>}
            </button>
          );
        })}
        <span className="dz-chip-key"><span className="dz-ring" />end of a line: observed so far</span>
      </div>
    </div>
  );
}

type Bin = { label: string; k: number; share?: number; belowFloor?: boolean; partlyBelowFloor?: boolean; tooFew?: boolean; aliveAtStart?: number };
const BIN_FROM = [0, 5 / 60, 0.25, 1, 3, 6, 12, 24, 72, 168];
const BIN_TO = [5 / 60, 0.25, 1, 3, 6, 12, 24, 72, 168, Infinity];

/** Time of death of tokens that ever had a real market: red up to the median, a line at the median (Design). */
export function KillZone({ bins, deaths, median, floorMinutes, medianLabel }: { bins: Bin[]; deaths: number; median: number | null; floorMinutes?: number; medianLabel: string }) {
  const [cumulative, setCumulative] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const own = bins.map((b) => b.share ?? (deaths ? b.k / deaths : 0));
  const totals = own.map((_, i) => own.slice(0, i + 1).reduce((s, x) => s + x, 0));
  const vals = bins.map((b, i) => ({ ...b, v: cumulative ? totals[i] : own[i], i }));
  const max = Math.max(0.01, ...vals.filter((v) => !v.tooFew).map((v) => v.v));
  const top = Math.ceil(max * 20) / 20;
  const mi = median === null ? -1 : BIN_FROM.findLastIndex((f) => f <= median);
  /* the line's place inside the median's bin, on the bin's own (log) scale */
  const within = mi < 0 ? 0 : (() => { const a = Math.max(BIN_FROM[mi], 1 / 60), b = Number.isFinite(BIN_TO[mi]) ? BIN_TO[mi] : BIN_FROM[mi] * 3; return Math.min(1, Math.max(0, Math.log(median! / a) / Math.log(b / a))); })();
  const H = 210;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><div className="dz-seg"><button data-on={!cumulative} onClick={() => setCumulative(false)}>Share</button><button data-on={cumulative} onClick={() => setCumulative(true)}>Cumulative</button></div></div>
      <div style={{ display: "grid", gridTemplateColumns: "34px 1fr", gap: 6, marginTop: 18 }}>
        <div style={{ position: "relative", height: H }} className="mono">{[1, 0.5, 0].map((f) => (<span key={f} className="dz-axis" style={{ position: "absolute", right: 0, top: `${(1 - f) * 100}%`, transform: "translateY(-50%)" }}>{(top * f * 100).toFixed(top * f * 100 % 1 ? 1 : 0)}%</span>))}</div>
        <div style={{ position: "relative" }}>
          <div style={{ position: "relative", display: "grid", gridTemplateColumns: `repeat(${vals.length}, minmax(0, 1fr))`, gap: 5, alignItems: "end", height: H, borderBottom: "1px solid var(--line)" }} role="img" aria-label="Time of death histogram">
            <div style={{ position: "absolute", left: 0, right: 0, top: H / 2, borderTop: "1px solid var(--grid)" }} />
            {vals.map((v) => (
              <div key={v.label} tabIndex={0} onMouseEnter={() => setHover(v.i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(v.i)} onBlur={() => setHover(null)} style={{ position: "relative", height: "100%", display: "flex", alignItems: "flex-end" }}>
                {v.tooFew ? <div style={{ width: "100%", height: 18, borderRadius: 3, border: "1px dashed var(--line)" }} />
                  : v.belowFloor ? <div style={{ width: "100%", height: 18, borderRadius: 3, border: "1px dashed var(--line)", background: "repeating-linear-gradient(45deg, var(--chip) 0 3px, transparent 3px 6px)" }} />
                  : <div style={{ width: "100%", height: `${Math.max(1, (v.v / top) * 100)}%`, borderRadius: "3px 3px 0 0", background: v.i <= mi ? "var(--down)" : "var(--seg)", opacity: v.partlyBelowFloor ? 0.6 : 1 }} />}
              </div>
            ))}
            {mi >= 0 && (
              <div style={{ position: "absolute", top: -22, bottom: 0, left: `calc(${((mi + within) / vals.length) * 100}%)`, borderLeft: "2px solid var(--text)", pointerEvents: "none" }}>
                <span className="dz-median mono">median {medianLabel}</span>
              </div>
            )}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${vals.length}, minmax(0, 1fr))`, gap: 5, marginTop: 6 }}>{vals.map((v) => <span key={v.label} className="dz-axis mono" style={{ textAlign: "center" }}>{v.label.replace(" min", "m").replace(" h", "h").replace(" d", "d").replace("–", "-")}</span>)}</div>
          {hover !== null && (() => { const v = vals[hover]; return (
            <div className="chart-tip" style={{ left: `${((hover + 0.5) / vals.length) * 100}%`, top: 0, whiteSpace: "normal", width: 220 }}>
              {v.tooFew ? `${v.label}: ${tooFew(v.aliveAtStart ?? 0)}` : v.belowFloor ? `${v.label}: below the measurement floor (about ${floorMinutes} min), a death this early cannot be seen` : `${v.label}: ${(v.v * 100).toFixed(1)}% ${cumulative ? "dead by then" : "of observed deaths"} (${v.k} tokens)${v.partlyBelowFloor ? `; partly below the measurement floor (about ${floorMinutes} min)` : ""}`}
            </div>); })()}
        </div>
      </div>
    </div>
  );
}

/** The funnel of all new launches: a coloured bar per stage (log scale), % of launched, and the share of the previous stage. */
export function FunnelBars({ launched, stages }: { launched: number; stages: Array<{ id: string; label: string; k: number; pct: number | null }> }) {
  const rows = [{ id: "launched", label: "Launched", k: launched, pct: 100 as number | null }, ...stages];
  const w = (p: number | null) => (p === null || p <= 0 ? 0 : Math.max(4, ((Math.log10(p) + 2) / 4) * 100));
  const grads = ["var(--seg)", "linear-gradient(90deg,#9945ff,#8a7dff)", "linear-gradient(90deg,#9945ff,#5f9bff)", "linear-gradient(90deg,#9945ff,#3bb7f0)", "linear-gradient(90deg,#9945ff,#1fd0c6)", "linear-gradient(90deg,#9945ff,#14f195)"];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      {rows.map((r, i) => {
        const prev = i > 0 ? rows[i - 1].pct : null;
        const ofPrev = r.pct !== null && prev ? (r.pct / prev) * 100 : null;
        return (
          <div key={r.id} className="dz-funnel-row">
            <span className="dz-funnel-label">{r.label}</span>
            <div className="dz-funnel-track">{r.pct !== null ? <div style={{ width: `${w(r.pct)}%`, background: grads[i] }}><b>{r.k.toLocaleString("en-US")}</b></div> : <span className="dz-funnel-few">{tooFew(r.k)}</span>}</div>
            <span className="dz-funnel-pct">{r.pct === null ? "–" : r.pct >= 10 ? `${r.pct.toFixed(0)}%` : `${r.pct.toFixed(1)}%`}</span>
            <span className="dz-funnel-prev mono">{i === 0 ? "" : ofPrev === null ? "–" : `${ofPrev.toFixed(1)}%`}</span>
          </div>
        );
      })}
    </div>
  );
}
