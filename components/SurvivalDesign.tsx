"use client";
import { LaunchpadMark, LaunchpadLabel } from "@/components/LaunchpadMark";
import { useEffect, useRef, useState } from "react";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { MIN_ALIVE, tooFew } from "@/lib/core/best";
import { tipAt } from "@/lib/chart-tip";
import { Tooltip } from "@/components/Tooltip";
import { binShort } from "@/lib/bin-label";
import { useChartTable } from "@/components/ChartTable";
import { axisFrac, axisStart, axisTicks, reaches7d } from "@/lib/time-axis";

/*
 * Survival page parts after Design's "SP Survival" (5 December 2026): the look is Design's, every number ours.
 */

type Point = { hours: number; survival: number; atRisk: number; backing?: { alive: number } };
export type DCurve = { launchpad: string; pools: number; everAlivePct: number; points: Point[]; aliveSoFar?: Record<number, number> };

/* the time axis: logarithmic and fixed from 1 h to the chosen range (24 h, 3 d or 7 d; default 7 d), whatever the data
 * reach (5–6 December 2026); ticks at nearly equal gaps (lib/time-axis.ts, 12 December 2026). The filled dots at
 * 1 h, 6 h, 1 d, 3 d and 7 d were only markers and went on 12 December 2026; the ring at a line's end stays. */
const RANGES: Array<[number, string]> = [[24, "24H"], [72, "3D"], [168, "7D"]];
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
const name = (id: string) => launchpadName(id);
const hrs = (h: number) => (h < 48 ? `${h} h` : h % 24 === 0 ? `${h / 24} d` : `${+(h / 24).toFixed(1)} d`);

/** A range button: one without data yet is disabled, with "not enough data yet" on hover (the span takes the hover). */
function RangeButton({ on, disabled, label, onClick }: { on: boolean; disabled: boolean; label: string; onClick: () => void }) {
  const button = <button data-on={on} disabled={disabled} onClick={onClick} className="mono">{label}</button>;
  return disabled ? <Tooltip text="not enough data yet">{button}</Tooltip> : button;
}

/** Curves by launchpad: a line through every hour with MIN_ALIVE alive, a ring at the end. The card's head (title, "i",
 * n) comes from the page; the switches sit on its right, the sentence below it, for the chosen range (leads by hours). */
export function SurvivalCurves({ curves, head, leads, right }: { curves: DCurve[]; head: React.ReactNode; leads?: Record<number, string | null>; right?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);
  /* 7D only once a launchpad has MIN_ALIVE alive at 7 d (12 December 2026); the chart opens on the longest range shown */
  const show7 = reaches7d(curves, MIN_ALIVE);
  const [END, setEnd] = useState(() => (show7 ? 168 : curves.some((c) => c.points.some((p) => p.hours > 24)) ? 72 : 24));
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
  const line = (c: DCurve) => c.points.filter((p) => p.hours >= 1 && p.hours <= END);
  const value = (c: DCurve, p: Point) => (mode === "alive" ? (c.everAlivePct > 0 ? p.survival / (c.everAlivePct / 100) : 0) : p.survival);
  const shown = curves.filter((c) => !hidden.includes(c.launchpad) && line(c).length);
  const max = Math.max(0.02, ...shown.flatMap((c) => line(c).map((p) => Math.min(1, value(c, p)))));
  const step = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25].find((x) => max / x <= 6) ?? 0.25;
  const top = Math.min(1, Math.ceil(max / step) * step);
  const H = 380, pad = { l: 44, r: 18, t: 14, b: 26 };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const x = (h: number) => r1(pad.l + axisFrac(h, END) * (width - pad.l - pad.r));
  const y = (v: number) => r1(pad.t + (1 - Math.min(v, top) / top) * (H - pad.t - pad.b));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
  const hoverHours = [...new Set(shown.flatMap((c) => line(c).map((p) => p.hours)))].sort((a, b) => a - b);
  const hx = hover !== null ? hoverHours[hover] ?? null : null;
  /* the furthest hour any launchpad reaches (MIN_ALIVE alive): 3D needs a point past 24 h; 7D is the default, fixed axis */
  const reach = Math.max(0, ...curves.flatMap((c) => c.points.filter((p) => p.hours >= 1).map((p) => p.hours)));
  const xTicks = axisTicks(END);
  const lead = leads?.[END] ?? null;
  return (
    <>
      <div className="dz-block-head">
        {head}
        <span className="dz-head-right">
          <span className="dz-seg"><button data-on={mode === "launched"} onClick={() => setMode("launched")}>% of launched</button><button data-on={mode === "alive"} onClick={() => setMode("alive")}>% of ever alive</button></span>
          <span className="dz-seg" role="group" aria-label="Time range">
            {RANGES.filter(([h]) => h !== 168 || show7).map(([h, l]) => <RangeButton key={h} label={l} on={END === h} disabled={h === 72 && reach <= 24} onClick={() => { setEnd(h); setHover(null); }} />)}
          </span>
          {right}
        </span>
      </div>
      {lead && <p className="dz-lead">{lead}</p>}
      <div ref={ref} style={{ position: "relative" }}>
        <svg className="chart-svg" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label="Survival curves by launchpad"
          onMouseMove={(e) => { if (!hoverHours.length) return; const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * width; let b = 0; hoverHours.forEach((h, i) => { if (Math.abs(x(h) - px) < Math.abs(x(hoverHours[b]) - px)) b = i; }); setHover(b); }}
          onMouseLeave={() => setHover(null)}>
          {ticks.map((v) => (<g key={v}><line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text className="chart-axis" x={pad.l - 10} y={y(v) + 3.5} textAnchor="end">{(v * 100).toFixed(step < 0.01 ? 1 : 0)}%</text></g>))}
          {xTicks.map(([h, l]) => (<text key={h} className="chart-axis" x={x(h)} y={H - 6} textAnchor={h === axisStart() ? "start" : h === END ? "end" : "middle"}>{l}</text>))}
          {shown.map((c) => {
            const p = line(c), last = p.at(-1)!;
            const col = launchpadColor(c.launchpad);
            return (
              <g key={c.launchpad}>
                {p.length > 1 && <path d={p.map((q, i) => `${i ? "L" : "M"}${x(q.hours)},${y(Math.min(1, value(c, q)))}`).join("")} fill="none" stroke={col} strokeWidth={2} strokeLinejoin="round" />}
                {/* the end: a ring (a launchpad with a single point is a dot in a ring) */}
                <circle cx={x(last.hours)} cy={y(Math.min(1, value(c, last)))} r={5} fill="var(--panel)" stroke={col} strokeWidth={2} />
                {p.length === 1 && <circle cx={x(last.hours)} cy={y(Math.min(1, value(c, last)))} r={2} fill={col} />}
              </g>
            );
          })}
          {hx !== null && <line x1={x(hx)} x2={x(hx)} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeDasharray="3 3" />}
        </svg>
        {hx !== null && (
          <div className="chart-tip" style={tipAt(x(hx) / width, 10)}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{hrs(hx)} after launch</div>
            {shown.map((c) => { const p = c.points.find((q) => q.hours === hx); const last = line(c).at(-1)!; return (<div key={c.launchpad} style={{ display: "flex", gap: 12, justifyContent: "space-between" }}><LaunchpadLabel id={c.launchpad} name={name(c.launchpad)} size={12} /><span>{p ? `${pct(Math.min(1, value(c, p)))} · ${p.backing?.alive ?? p.atRisk} alive` : hx > last.hours ? `Fewer than ${MIN_ALIVE} alive past ${hrs(last.hours)} so far` : "–"}</span></div>); })}
          </div>
        )}
      </div>
      {/* centred on the plot area, not the card (12 December 2026); a disabled chip explains itself in the app's tooltip */}
      <div className="dz-chips" style={{ justifyContent: "center", paddingLeft: pad.l, paddingRight: pad.r }}>
        {curves.map((c) => {
          const none = !line(c).length;
          const chip = (
            <button key={c.launchpad} className="dz-chip" data-off={none || hidden.includes(c.launchpad)} disabled={none}
              onClick={() => setHidden((h) => (h.includes(c.launchpad) ? h.filter((v) => v !== c.launchpad) : [...h, c.launchpad]))} aria-pressed={!hidden.includes(c.launchpad)}>
              <span style={{ width: 12, height: 3, borderRadius: 2, background: launchpadColor(c.launchpad) }} />
              <LaunchpadMark id={c.launchpad} size={13} /><b>{name(c.launchpad)}</b><span className="mono">n={c.pools.toLocaleString("en-US")}</span>
            </button>
          );
          return none ? <Tooltip key={c.launchpad} text={`Fewer than ${MIN_ALIVE} sampled tokens alive at 1 h yet (${c.aliveSoFar?.[1] ?? 0} so far)`}>{chip}</Tooltip> : chip;
        })}
      </div>
    </>
  );
}

type Bin = { label: string; k: number; share?: number; belowFloor?: boolean; partlyBelowFloor?: boolean; tooFew?: boolean; aliveAtStart?: number };
const BIN_FROM = [0, 5 / 60, 0.25, 1, 3, 6, 12, 24, 72, 168];
const BIN_TO = [5 / 60, 0.25, 1, 3, 6, 12, 24, 72, 168, Infinity];

/** Time of death of tokens that ever had a real market: red up to the median, a line at the median (Design). */
export function KillZone({ bins, deaths, median, floorMinutes, medianLabel, head, lead }: { bins: Bin[]; deaths: number; median: number | null; floorMinutes?: number; medianLabel: string; head: React.ReactNode; lead?: string | null }) {
  const [cumulative, setCumulative] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const { table, toggle } = useChartTable();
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
    <>
      <div className="dz-block-head">
        {head}
        <span className="dz-head-right"><span className="dz-seg"><button data-on={!cumulative} onClick={() => setCumulative(false)}>Share</button><button data-on={cumulative} onClick={() => setCumulative(true)}>Cumulative</button></span>{toggle}</span>
      </div>
      {lead && <p className="dz-lead">{lead}</p>}
      {table ? (
        <div className="tbl-scroll"><table className="table" style={{ fontSize: 12.5 }}>
          <thead><tr><th>Time of death</th><th style={{ textAlign: "right" }}>{cumulative ? "Dead by then" : "Share of deaths"}</th><th>Tokens</th></tr></thead>
          <tbody>{vals.map((v) => (
            <tr key={v.label} style={{ cursor: "default" }}><td>{v.label}</td><td style={{ textAlign: "right" }}>{v.tooFew ? "too few yet" : v.belowFloor ? "below the floor" : `${(v.v * 100).toFixed(1)}%`}</td><td>{v.k.toLocaleString("en-US")}</td></tr>
          ))}</tbody>
        </table></div>
      ) : (
      <div style={{ display: "grid", gridTemplateColumns: "34px 1fr", gap: 6, marginTop: 26 }}>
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
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${vals.length}, minmax(0, 1fr))`, gap: 5, marginTop: 6 }}>{vals.map((v) => <span key={v.label} className="dz-axis mono kz-lab" data-odd={v.i % 2 === 1 || undefined} style={{ textAlign: "center" }}>{binShort(v.label)}</span>)}</div>
          {hover !== null && (() => { const v = vals[hover]; return (
            <div className="chart-tip" style={{ ...tipAt((hover + 0.5) / vals.length, 0), whiteSpace: "normal", width: 220 }}>
              {v.tooFew ? `${v.label}: ${tooFew(v.aliveAtStart ?? 0)}` : v.belowFloor ? `${v.label}: below the measurement floor (about ${floorMinutes} min), a death this early cannot be seen` : `${v.label}: ${(v.v * 100).toFixed(1)}% ${cumulative ? "dead by then" : "of observed deaths"} (${v.k.toLocaleString("en-US")} tokens)${v.partlyBelowFloor ? `; partly below the measurement floor (about ${floorMinutes} min)` : ""}`}
            </div>); })()}
        </div>
      </div>
      )}
      {/* 15 December 2026: what the bar styles mean (the same rules as the bars above) */}
      {!table && (
        <div className="kz-legend mono">
          <span><i className="kz-key" data-k="red" />up to the median</span>
          <span><i className="kz-key" data-k="grey" />after the median</span>
          {vals.some((v) => v.partlyBelowFloor) && <span><i className="kz-key" data-k="dim" />partly below the floor</span>}
          {vals.some((v) => v.belowFloor) && <span><i className="kz-key" data-k="hatch" />{`below the floor (~${floorMinutes} min)`}</span>}
          {vals.some((v) => v.tooFew) && <span><i className="kz-key" data-k="dash" />{`fewer than ${MIN_ALIVE} alive yet`}</span>}
        </div>
      )}
    </>
  );
}

/** The funnel of all new launches: a coloured bar per stage (log scale), % of launched, and the share of the previous stage. */
/* one rounding for both columns: one decimal under 10 %, whole numbers from 10 % (6 December 2026) */
const share = (v: number | null) => (v === null ? "–" : v >= 9.95 ? `${v.toFixed(0)}%` : `${v.toFixed(1)}%`);

export function FunnelBars({ launched, stages }: { launched: number; stages: Array<{ id: string; label: string; k: number; pct: number | null }> }) {
  /* rows spread evenly over the card's height, so the funnel lines up with the kill zone beside it (6 December 2026) */
  const rows = [{ id: "launched", label: "Launched", k: launched, pct: 100 as number | null }, ...stages];
  const w = (p: number | null) => (p === null || p <= 0 ? 0 : Math.max(4, ((Math.log10(p) + 2) / 4) * 100));
  const grads = ["var(--seg)", ...["#8a7dff", "#6f8cff", "#5f9bff", "#3bb7f0", "#2bc4dc", "#1fd0c6", "#14f195"].map((c) => `linear-gradient(90deg,#9945ff,${c})`)];
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 9, minHeight: 0 }}>
      {/* column heads (15 December 2026) */}
      <div className="dz-funnel-row dz-funnel-head mono" aria-hidden><span /><span /><span>of all launches</span><span>of previous step</span></div>
      {rows.map((r, i) => {
        const prev = i > 0 ? rows[i - 1].pct : null;
        const ofPrev = r.pct !== null && prev ? (r.pct / prev) * 100 : null;
        return (
          <div key={r.id} className="dz-funnel-row">
            <span className="dz-funnel-label">{r.label}</span>
            {/* the count inside a wide bar, right after a short one (never out of the track); "11.6k" on a phone */}
            <div className="dz-funnel-track">{r.pct !== null ? (() => {
              const n = <b className="dz-funnel-n"><span className="n-full">{r.k.toLocaleString("en-US")}</span><span className="n-short">{r.k >= 1000 ? `${(r.k / 1000).toFixed(1)}k` : r.k}</span></b>;
              return w(r.pct) >= 45 ? <div style={{ width: `${w(r.pct)}%`, background: grads[Math.min(i, grads.length - 1)] }}>{n}</div>
                : <><div style={{ width: `${w(r.pct)}%`, flex: "none", background: grads[Math.min(i, grads.length - 1)] }} />{n}</>;
            })() : <span className="dz-funnel-few">{tooFew(r.k)}</span>}</div>
            <span className="dz-funnel-pct">{share(r.pct)}</span>
            <span className="dz-funnel-prev mono">{i === 0 ? "" : share(ofPrev)}</span>
          </div>
        );
      })}
    </div>
  );
}
