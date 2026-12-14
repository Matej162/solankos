"use client";
import { LaunchpadMark, LaunchpadLabel } from "@/components/LaunchpadMark";
import { useEffect, useMemo, useRef, useState } from "react";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { MIN_ALIVE } from "@/lib/core/best";
import { tipAt } from "@/lib/chart-tip";
import { rangeFor, axisFrac, axisStart, axisTicks, reaches7d } from "@/lib/time-axis";

export type CurvePoint = { hours: number; survival: number; atRisk: number };
export type Curve = { launchpad: string; pools: number; everAlivePct: number; points: CurvePoint[] };

const label = (h: number) => (h < 24 || h % 24 ? `${h}h` : `${h / 24}d`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);

/**
 * Survival curves by launchpad on a log time axis (1 h → 7 d). Kaplan–Meier share still alive; a point needs at least
 * MIN_ALIVE tokens alive and observed (lib/core/best.ts), so a curve ends at its last such hour. Legend with sample sizes, crosshair tooltip with every
 * series, and a table view (required: some series colours are under 3:1 on the light surface).
 */
export function SurvivalChart({ curves, mode = "launched", height = 340, marker, allow7d }: { curves: Curve[]; mode?: "launched" | "alive"; height?: number; marker?: { hours: number; label: string }; allow7d?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 900));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const value = (c: Curve, p: CurvePoint) => (mode === "alive" ? (c.everAlivePct > 0 ? p.survival / (c.everAlivePct / 100) : 0) : p.survival);
  const shown = curves.filter((c) => !hidden.includes(c.launchpad));
  const ok = (p: CurvePoint | undefined): p is CurvePoint => !!p && p.atRisk >= MIN_ALIVE;
  const drawn = (c: Curve) => c.points.filter((p) => p.hours >= 1 && ok(p));
  const shownPts = (c: Curve) => drawn(c).filter((p) => p.hours <= END);
  /* the axis runs to the range (1 d, 3 d or 7 d) that holds the last drawn point, with the ticks of the Survival page
   * (lib/time-axis.ts, 12 December 2026) */
  /* 7 d only once a launchpad has MIN_ALIVE alive at 7 d (allow7d from the page, which sees every launchpad; else these curves) */
  const END = Math.min(rangeFor(Math.max(1, ...curves.flatMap((c) => drawn(c).map((p) => p.hours)))), (allow7d ?? reaches7d(curves, MIN_ALIVE)) ? 168 : 72);
  const hours = useMemo(() => [...new Set(curves.flatMap((c) => c.points.map((p) => p.hours)))].filter((h) => h >= 1 && h <= END).sort((a, b) => a - b), [curves, END]);
  const max = Math.max(0.02, ...shown.flatMap((c) => shownPts(c).map((p) => Math.min(1, value(c, p)))));
  /* Round tick steps: 1, 2, 5 or 10 percentage points, four or five gridlines. */
  const step = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25].find((s) => max / s <= 5) ?? 0.25;
  const top = Math.min(1, Math.ceil(max / step) * step);
  const pad = { l: 44, r: 16, t: 12, b: 26 };
  /* Coordinates rounded to 0.1 px: server and browser round Math.log differently in the last digit (hydration). */
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const x = (h: number) => r1(pad.l + axisFrac(h, END) * (width - pad.l - pad.r));
  const y = (v: number) => r1(pad.t + (1 - Math.min(v, top) / top) * (height - pad.t - pad.b));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
  const hx = hover !== null ? hours[hover] : null;

  return (
    <div ref={ref} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 12.5, alignItems: "center" }}>
        {curves.map((c) => (
          <button key={c.launchpad} onClick={() => setHidden((h) => (h.includes(c.launchpad) ? h.filter((x) => x !== c.launchpad) : [...h, c.launchpad]))} aria-pressed={!hidden.includes(c.launchpad)}
            style={{ all: "unset", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, opacity: hidden.includes(c.launchpad) ? 0.4 : 1 }}>
            <span style={{ width: 14, height: 3, borderRadius: 2, background: launchpadColor(c.launchpad) }} />
            {c.launchpad !== "all" && <LaunchpadMark id={c.launchpad} size={13} />}<span style={{ color: "var(--text)" }}>{launchpadName(c.launchpad)}</span><span className="mono" style={{ color: "var(--dim)", fontSize: 11 }}>n={c.pools.toLocaleString("en-US")}</span>
          </button>
        ))}
        <button className="btn" style={{ height: 26, fontSize: 11.5, padding: "0 9px", marginLeft: "auto" }} onClick={() => setTable(!table)}>{table ? "Chart" : "Table"}</button>
      </div>
      {table ? (
        <div className="tbl-scroll">
          <table className="table" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Launchpad</th><th>n</th>{[1, 3, 6, 12, 24, 72, 168].map((h) => <th key={h}>{label(h)}</th>)}</tr></thead>
            <tbody>{curves.map((c) => (<tr key={c.launchpad} style={{ cursor: "default" }}><td><LaunchpadLabel id={c.launchpad} /></td><td style={{ textAlign: "left" }}>{c.pools.toLocaleString("en-US")}</td>
              {[1, 3, 6, 12, 24, 72, 168].map((h) => { const p = c.points.find((q) => q.hours === h); return <td key={h}>{ok(p) ? <>{pct(value(c, p))} <span style={{ color: "var(--dim)", fontSize: 11 }}>· {p.atRisk.toLocaleString("en-US")}</span></> : "–"}</td>; })}</tr>))}</tbody>
          </table>
          <div className="kpi-sub" style={{ marginTop: 6 }}>Share alive · then the tokens still observed and alive at that time. “–”: fewer than {MIN_ALIVE} tokens alive and observed this long yet.</div>
        </div>
      ) : (
        <div style={{ position: "relative" }}>
          <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label="Survival curves by launchpad"
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * width; let b = 0; hours.forEach((h, i) => { if (Math.abs(x(h) - px) < Math.abs(x(hours[b]) - px)) b = i; }); setHover(b); }}
            onMouseLeave={() => setHover(null)}>
            {ticks.map((v) => (<g key={v}><line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text className="chart-axis" x={pad.l - 8} y={y(v) + 3.5} textAnchor="end">{(v * 100).toFixed(step < 0.01 ? 1 : 0)}%</text></g>))}
            {axisTicks(END).map(([h, l]) => (<text key={h} className="chart-axis" x={x(h)} y={height - 6} textAnchor={h === axisStart() ? "start" : h === END ? "end" : "middle"}>{l}</text>))}
            {shown.map((c) => {
              const pts = shownPts(c);
              /* one point: a dot with a ring, so a curve with a single age still shows (9 December 2026) */
              if (pts.length === 1) return <circle key={c.launchpad} cx={x(pts[0].hours)} cy={y(Math.min(1, value(c, pts[0])))} r={5} fill="var(--panel)" stroke={launchpadColor(c.launchpad)} strokeWidth={2.5} />;
              if (pts.length < 2) return null;
              return <path key={c.launchpad} d={pts.map((p, i) => `${i ? "L" : "M"}${x(p.hours).toFixed(1)},${y(Math.min(1, value(c, p))).toFixed(1)}`).join("")} fill="none" stroke={launchpadColor(c.launchpad)} strokeWidth={2} strokeLinejoin="round" />;
            })}
            {marker && marker.hours >= 1 && (
              <g>
                <line x1={x(Math.min(marker.hours, END))} x2={x(Math.min(marker.hours, END))} y1={pad.t} y2={height - pad.b} stroke="var(--spark)" strokeWidth={2} />
                {/* the label stays inside the plot: it flips to the left of the line near the right edge */}
                <rect x={Math.min(x(Math.min(marker.hours, END)) - 4, width - pad.r - (marker.label.length * 6.6 + 12))} y={pad.t} width={marker.label.length * 6.6 + 12} height={18} rx={4} fill="var(--spark)" />
                <text x={Math.min(x(Math.min(marker.hours, END)) - 4, width - pad.r - (marker.label.length * 6.6 + 12)) + 6} y={pad.t + 12.5} style={{ font: "600 11px var(--font-geist-mono)", fill: "#06120c" }}>{marker.label}</text>
              </g>
            )}
            {hx !== null && <line x1={x(hx)} x2={x(hx)} y1={pad.t} y2={height - pad.b} stroke="var(--muted)" strokeDasharray="3 3" />}
            {hx !== null && shown.map((c) => { const p = c.points.find((q) => q.hours === hx); return ok(p) ? <circle key={c.launchpad} cx={x(hx)} cy={y(Math.min(1, value(c, p)))} r={4} fill={launchpadColor(c.launchpad)} stroke="var(--panel)" strokeWidth={2} /> : null; })}
          </svg>
          {hx !== null && (
            <div className="chart-tip" style={tipAt(x(hx) / width, 12)}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{label(hx)} after launch</div>
              {shown.map((c) => { const p = c.points.find((q) => q.hours === hx); return (<div key={c.launchpad} style={{ display: "flex", gap: 10, justifyContent: "space-between" }}><LaunchpadLabel id={c.launchpad} size={12} /><span>{ok(p) ? `${pct(value(c, p))} (${p.atRisk})` : drawn(c).length && hx > drawn(c).at(-1)!.hours ? `Fewer than ${MIN_ALIVE} alive past ${label(drawn(c).at(-1)!.hours)} so far` : "–"}</span></div>); })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
