"use client";
import { useEffect, useRef, useState } from "react";
import { tipAt } from "@/lib/chart-tip";

export type MiniPoint = { x: number; y: number; tip: string };

/**
 * A single survival line (Overview hero, Token report): time on a square-root axis so the first hours keep their room,
 * share on a linear axis from 0. Only the points it is given are drawn (each already has at least 5 tokens alive behind
 * it), so the axis ends where the data ends. Crosshair tooltip on hover or focus; the highlighted stretch and the dots
 * mark the two ages a sentence compares.
 */
export function MiniCurve({ points, xMax, xMin = 0, xTicks, height = 150, highlight, dots = [], label, color = "var(--spark)", bare = false, linear = false }: {
  points: MiniPoint[]; xMax: number; xMin?: number; xTicks: Array<{ x: number; label: string }>; height?: number;
  highlight?: [number, number]; dots?: Array<{ x: number; label: string }>; label: string; color?: string;
  /* linear: an even time axis (Overview hero card, Matej 12 December 2026); otherwise square-root */
  linear?: boolean;
  /* bare: no gridlines or share axis (Overview hero card, 5 December 2026): 0 to 100 %, the dots carry the labels */
  bare?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 480));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (points.length < 2) return null;
  const max = Math.max(...points.map((p) => p.y));
  /* round top: 1, 2, 5 steps, four gridlines at most */
  const step = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25].find((s) => max / s <= 4) ?? 0.25;
  const top = bare ? 1 : Math.min(1, Math.ceil(max / step) * step);
  const pad = bare ? { l: 8, r: 18, t: 22, b: 22 } : { l: 38, r: 14, t: 18, b: 22 };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const x = (v: number) => r1(pad.l + ((r: number) => (linear ? r : Math.sqrt(r)))(Math.max(0, v - xMin) / Math.max(1e-9, xMax - xMin)) * (width - pad.l - pad.r));
  const y = (v: number) => r1(pad.t + (1 - Math.min(v, top) / top) * (height - pad.t - pad.b));
  const path = (list: MiniPoint[]) => list.map((p, i) => `${i ? "L" : "M"}${x(p.x)},${y(p.y)}`).join("");
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
  /* x labels that do not overlap (13 December 2026, Matej: on a phone the Token report's "+1h +3h +6h" ran together):
   * a label is kept only with room after the one before (its text at about 6.2 px a character, 6 px apart); the first
   * and the last are always kept, the last one wins over the label before it */
  const labelW = (t: { label: string }) => t.label.length * 6.2;
  const shownTicks: typeof xTicks = [];
  for (const t of [...xTicks].sort((a, b) => a.x - b.x)) {
    const prev = shownTicks.at(-1);
    const gap = (p: typeof t, q: typeof t) => x(q.x) - x(p.x) - (labelW(p) + labelW(q)) / 2;
    if (!prev || gap(prev, t) >= 6) shownTicks.push(t);
    else if (t === xTicks.reduce((m, q) => (q.x > m.x ? q : m)) && shownTicks.length > 1) { shownTicks.pop(); const p2 = shownTicks.at(-1)!; if (gap(p2, t) >= 6) shownTicks.push(t); else { shownTicks.pop(); shownTicks.push(t); } }
  }
  const hp = hover !== null ? points[hover] : null;
  const seg = highlight ? points.filter((p) => p.x >= highlight[0] && p.x <= highlight[1]) : [];
  const nearest = (px: number) => points.reduce((b, p, i) => (Math.abs(x(p.x) - px) < Math.abs(x(points[b].x) - px) ? i : b), 0);
  return (
    <div ref={ref} style={{ position: "relative", zIndex: 1 }}>
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={label} tabIndex={0}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(nearest(((e.clientX - r.left) / r.width) * width)); }}
        onMouseLeave={() => setHover(null)} onFocus={() => setHover(points.length - 1)} onBlur={() => setHover(null)}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? 0) - 1)); if (e.key === "ArrowRight") setHover((h) => Math.min(points.length - 1, (h ?? -1) + 1)); }}>
        {!bare && ticks.map((v) => (<g key={v}><line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text className="chart-axis" x={pad.l - 7} y={y(v) + 3.5} textAnchor="end">{(v * 100).toFixed(step < 0.01 ? 1 : 0)}%</text></g>))}
        {shownTicks.map((t) => (<text key={t.x} className="chart-axis" x={x(t.x)} y={height - 5} textAnchor={t.x === xMin ? "start" : t.x >= xMax ? "end" : "middle"}>{t.label}</text>))}
        <path d={path(points)} fill="none" stroke={highlight ? "var(--muted)" : color} strokeWidth={2} strokeLinejoin="round" />
        {seg.length > 1 && <path d={path(seg)} fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" />}
        {dots.map((d) => { const p = points.find((q) => q.x === d.x); return p ? (
          <g key={d.x}>
            <circle cx={x(p.x)} cy={y(p.y)} r={4.5} fill="var(--panel)" stroke={color} strokeWidth={2} />
            <text x={x(p.x)} y={y(p.y) - 9} textAnchor={x(p.x) > width - 40 ? "end" : "middle"} style={{ font: "500 10.5px var(--font-geist-mono)", fill: "var(--text)" }}>{d.label}</text>
          </g>) : null; })}
        {hp && <line x1={x(hp.x)} x2={x(hp.x)} y1={pad.t} y2={height - pad.b} stroke="var(--muted)" strokeDasharray="3 3" />}
        {hp && <circle cx={x(hp.x)} cy={y(hp.y)} r={4} fill={color} stroke="var(--panel)" strokeWidth={2} />}
      </svg>
      {hp && <div className="chart-tip" style={{ ...tipAt(x(hp.x) / width, y(hp.y) - 24, { minTop: 0, maxTop: Math.max(0, height - 80) }), whiteSpace: "normal", width: 210 }}>{hp.tip}</div>}
    </div>
  );
}

/** Short bars with a tooltip each (kill zone, ETF flows): value 0–1 of the tallest, gaps hatched. */
export function MiniBars({ bars, height = 110, signed = false, label }: {
  bars: Array<{ key: string; v: number | null; tip: string; color?: string; hatch?: boolean }>; height?: number; signed?: boolean; label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  /* signed (12 December 2026, Matej): the scale runs from the lowest to the highest value with zero between them, not
   * symmetric around zero, so the bars fill the height; "half" is where zero sits */
  const hi = Math.max(0, ...bars.map((b) => b.v ?? 0)), lo = Math.max(0, ...bars.map((b) => -(b.v ?? 0)));
  const span = signed ? hi + lo : Math.max(...bars.map((b) => Math.abs(b.v ?? 0)));
  const half = signed ? (span > 0 ? Math.round(2 + (hi / span) * (height - 4)) : height / 2) : height;
  const unit = span > 0 ? (signed ? height - 4 : height - 2) / span : 0;
  const nullTop = signed ? Math.min(Math.max(0, half - 8), height - 16) : half - 16;
  return (
    <div style={{ position: "relative", zIndex: 1 }}>
      <div role="img" aria-label={label} style={{ display: "grid", gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))`, gap: 3, height, position: "relative", borderBottom: signed ? undefined : "1px solid var(--line)" }}>
        {signed && <div style={{ position: "absolute", left: 0, right: 0, top: half, borderTop: "1px solid var(--line)" }} />}
        {bars.map((b, i) => {
          const h = b.v === null ? 0 : Math.max(2, Math.abs(b.v) * unit);
          const top = b.v === null || b.hatch ? nullTop : signed ? (b.v >= 0 ? half - h : half) : height - h;
          return (
            <div key={b.key} tabIndex={0} aria-label={b.tip} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} style={{ position: "relative", height }}>
              {b.v === null || b.hatch ? (
                <div style={{ position: "absolute", left: 0, right: 0, top, height: 16, borderRadius: 3, border: "1px dashed var(--line)", background: "repeating-linear-gradient(45deg, var(--chip) 0 3px, transparent 3px 6px)" }} />
              ) : (
                <div style={{ position: "absolute", left: 0, right: 0, top, height: h, borderRadius: signed && b.v < 0 ? "0 0 3px 3px" : "3px 3px 0 0", /* a published 0 (e.g. an ETF day without flows): a thin neutral line */ background: b.color ?? (b.v > 0 ? "var(--up)" : b.v < 0 ? "var(--down)" : "var(--muted)"), opacity: hover === null || hover === i ? 1 : 0.55 }} />
              )}
            </div>
          );
        })}
      </div>
      {hover !== null && <div className="chart-tip" style={{ ...tipAt((hover + 0.5) / bars.length, 0), whiteSpace: "normal", width: 200 }}>{bars[hover].tip}</div>}
    </div>
  );
}
