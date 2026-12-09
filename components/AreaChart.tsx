"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { tipAt } from "@/lib/chart-tip";

export type Point = { t: number; v: number; reconstructed?: boolean };

const fmtUsd = (v: number) =>
  Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 100 ? `$${v.toFixed(0)}` : `$${v.toFixed(2)}`;
const fmtDate = (t: number, span: number) => {
  const d = new Date(t);
  if (span <= 2 * 86_400_000) return d.toISOString().slice(11, 16);
  if (span <= 120 * 86_400_000) return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return d.toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " '");
};

function niceTicks(min: number, max: number, count = 5) {
  const span = max - min || Math.abs(max) || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) ticks.push(v);
  return ticks;
}

/* the value axis is on the right, next to the last-value pill (8 December 2026) */
const pad = { l: 12, r: 72, t: 12, b: 26 };

/**
 * Single-series area chart: one line, a soft fill, recessive grid, crosshair and tooltip on hover (the SOL ETF tooltip:
 * date, then a dot, the series and its value; 8 December 2026), the last value as a pill at the right end. Points marked
 * `reconstructed` are drawn dashed (and the tooltip says so). The value axis is on the right; a tick label the pill would
 * cover is left out.
 */
export function AreaChart({ points, height = 300, format = fmtUsd, label, tipLabel }: { points: Point[]; height?: number; format?: (v: number) => string; label: string; tipLabel?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 900));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0].t, t1 = points.at(-1)!.t;
    let lo = Math.min(...points.map((p) => p.v)), hi = Math.max(...points.map((p) => p.v));
    const ticks = niceTicks(lo, hi);
    lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks.at(-1)!);
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const x = (t: number) => r1(pad.l + ((t - t0) / (t1 - t0 || 1)) * (width - pad.l - pad.r));
    const y = (v: number) => r1(pad.t + (1 - (v - lo) / (hi - lo || 1)) * (height - pad.t - pad.b));
    const path = (list: Point[]) => list.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    const split = points.findIndex((p) => !p.reconstructed);
    const recon = split === -1 ? points : points.slice(0, Math.max(split + 1, 0));
    const measured = split === -1 ? [] : points.slice(split);
    const area = `${path(points)}L${x(t1).toFixed(1)},${y(lo).toFixed(1)}L${x(t0).toFixed(1)},${y(lo).toFixed(1)}Z`;
    /* as many dates as fit, about 80 px each (3–4 on a phone, 6 on a wide screen) */
    const nx = Math.max(2, Math.min(6, Math.floor((width - pad.l - pad.r) / 80)));
    const xTicks = Array.from({ length: nx }, (_, i) => t0 + ((t1 - t0) * i) / (nx - 1));
    return { x, y, ticks, xTicks, area, reconPath: split === 0 ? "" : path(recon), measuredPath: measured.length > 1 ? path(measured) : "", span: t1 - t0, lo };
  }, [points, width, height]);

  if (!geo) return <div className="section-note" style={{ padding: 20 }}>Not enough data for {label} yet.</div>;
  const last = points.at(-1)!;
  const h = hover !== null ? points[hover] : null;
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * width;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(geo.x(points[i].t) - px) < Math.abs(geo.x(points[best].t) - px)) best = i;
    setHover(best);
  };
  return (
    <div ref={ref} className="chart-wrap">
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={`${label}, latest ${format(last.v)}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {geo.ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={geo.y(v)} y2={geo.y(v)} stroke="var(--grid)" />
            {Math.abs(geo.y(v) - geo.y(last.v)) >= 16 && <text className="chart-axis" x={width - pad.r + 10} y={geo.y(v) + 3.5} textAnchor="start">{format(v)}</text>}
          </g>
        ))}
        {geo.xTicks.map((t, i) => (<text key={i} className="chart-axis" x={geo.x(t)} y={height - 6} textAnchor={i === 0 ? "start" : i === geo.xTicks.length - 1 ? "end" : "middle"}>{fmtDate(t, geo.span)}</text>))}
        <text className="chart-watermark" x={(width - pad.r + pad.l) / 2} y={height / 2} textAnchor="middle">solana pulse</text>
        <path d={geo.area} fill="var(--spark-fill)" />
        {geo.reconPath && <path d={geo.reconPath} fill="none" stroke="var(--spark)" strokeWidth={2} strokeDasharray="5 4" opacity={0.85} />}
        {geo.measuredPath && <path d={geo.measuredPath} fill="none" stroke="var(--spark)" strokeWidth={2} />}
        <rect x={width - pad.r + 6} y={geo.y(last.v) - 10} width={pad.r - 8} height={20} rx={4} fill="var(--spark)" />
        <text x={width - pad.r + 6 + (pad.r - 8) / 2} y={geo.y(last.v) + 4} textAnchor="middle" style={{ font: "600 11px var(--font-geist-mono)", fill: "#06120c" }}>{format(last.v)}</text>
        {h && (
          <g>
            <line x1={geo.x(h.t)} x2={geo.x(h.t)} y1={pad.t} y2={height - pad.b} stroke="var(--muted)" strokeDasharray="3 3" />
            <circle cx={geo.x(h.t)} cy={geo.y(h.v)} r={4.5} fill="var(--spark)" stroke="var(--panel)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {h && (
        <div className="etf-tip" style={tipAt(geo.x(h.t) / width, geo.y(h.v) - 24, { minTop: 4, maxTop: height - 80 })}>
          <b>{new Date(h.t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: geo.span <= 2 * 86_400_000 ? "short" : undefined, timeZone: "UTC" })}</b>
          <span className="etf-tip-row"><span><i style={{ background: "var(--spark)" }} />{tipLabel ?? label}</span><b>{format(h.v)}</b></span>
          {h.reconstructed && <span style={{ color: "var(--text2)" }}>reconstructed</span>}
        </div>
      )}
    </div>
  );
}

export { fmtUsd };
