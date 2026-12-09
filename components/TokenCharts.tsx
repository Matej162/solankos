"use client";
import { useEffect, useRef, useState } from "react";
import { tipAt } from "@/lib/chart-tip";

/* Token report v2 charts (9 December 2026): live CoinGecko hourly candles and holder counts, nothing estimated. */

const useWidth = (fallback: number) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || fallback));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, width] as const;
};
const money = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(0)}`);
import { priceText } from "@/lib/core/token-metrics";
const when = (t: number) => new Date(t * 1000).toUTCString().slice(5, 22) + " UTC";

/**
 * Price (top pool, hourly close) over hourly volume (top pools summed), last 7 days. The hours used for the half-life
 * fit (the last 72 complete hours) are drawn brighter. Crosshair tooltip on hover or focus, arrow keys step.
 */
export function PriceVolume({ points, fitFrom, fitTo, label }: { points: Array<{ t: number; close: number; volume: number }>; fitFrom: number; fitTo: number; label: string }) {
  const [ref, width] = useWidth(640);
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return null;
  const H = 210, VH = 60, gap = 10, pad = { l: 8, r: 64, t: 10 };
  /* a fixed 7-day axis (168 hourly slots ending at the running hour): a token with few traded hours keeps thin bars */
  const t1 = Math.max(fitTo, points.at(-1)!.t), t0 = t1 - 167 * 3600;
  const lo = Math.min(...points.map((p) => p.close)), hi = Math.max(...points.map((p) => p.close));
  const vmax = Math.max(1e-9, ...points.map((p) => p.volume));
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (width - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / Math.max(1e-12, hi - lo)) * (H - pad.t - 6);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.close).toFixed(1)}`).join("");
  const bw = Math.max(1, (width - pad.l - pad.r) / 168 - 1);
  const hp = hover !== null ? points[hover] : null;
  const nearest = (px: number) => points.reduce((b, p, i) => (Math.abs(x(p.t) - px) < Math.abs(x(points[b].t) - px) ? i : b), 0);
  const total = H + gap + VH + 18;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <svg className="chart-svg" viewBox={`0 0 ${width} ${total}`} height={total} role="img" aria-label={label} tabIndex={0}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(nearest(((e.clientX - r.left) / r.width) * width)); }}
        onMouseLeave={() => setHover(null)} onFocus={() => setHover(points.length - 1)} onBlur={() => setHover(null)}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? 0) - 1)); if (e.key === "ArrowRight") setHover((h) => Math.min(points.length - 1, (h ?? -1) + 1)); }}>
        <defs><linearGradient id="tk-pv" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#9945FF" /><stop offset="1" stopColor="#14F195" /></linearGradient></defs>
        {[hi, (hi + lo) / 2, lo].map((v) => (<g key={v}><line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text className="chart-axis" x={width - pad.r + 6} y={y(v) + 3.5}>{priceText(v)}</text></g>))}
        <path d={`${line}L${x(t1).toFixed(1)},${H}L${x(t0).toFixed(1)},${H}Z`} fill="url(#tk-pv)" opacity={0.1} />
        <path d={line} fill="none" stroke="url(#tk-pv)" strokeWidth={2} strokeLinejoin="round" />
        {points.map((p) => {
          const h = Math.max(1, (p.volume / vmax) * VH);
          const inFit = p.t >= fitFrom && p.t < fitTo;
          return <rect key={p.t} x={x(p.t) - bw / 2} y={H + gap + VH - h} width={bw} height={h} rx={1} fill="var(--acc)" opacity={inFit ? 0.85 : 0.3} />;
        })}
        <text className="chart-axis" x={pad.l} y={total - 3}>7d ago</text>
        <text className="chart-axis" x={(width - pad.r) / 2} y={total - 3} textAnchor="middle">volume per hour · brighter = last 72 h used for the half-life</text>
        <text className="chart-axis" x={width - pad.r} y={total - 3} textAnchor="end">now</text>
        {hp && <line x1={x(hp.t)} x2={x(hp.t)} y1={pad.t} y2={H + gap + VH} stroke="var(--muted)" strokeDasharray="3 3" />}
        {hp && <circle cx={x(hp.t)} cy={y(hp.close)} r={4} fill="var(--text)" stroke="var(--panel)" strokeWidth={2} />}
      </svg>
      {hp && <div className="chart-tip" style={{ ...tipAt(x(hp.t) / width, 8), width: 200, whiteSpace: "normal" }}><b>{when(hp.t)}</b><br />Close {priceText(hp.close)}<br />Volume {money(hp.volume)}</div>}
    </div>
  );
}

/** Holder count per day (CoinGecko holders chart), a single line with a tooltip per day. */
export function HoldersLine({ points, label }: { points: Array<{ t: number; n: number }>; label: string }) {
  const [ref, width] = useWidth(300);
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return null;
  const H = 64, pad = 4;
  const lo = Math.min(...points.map((p) => p.n)), hi = Math.max(...points.map((p) => p.n));
  const x = (i: number) => pad + (i / (points.length - 1)) * (width - 2 * pad);
  const y = (n: number) => pad + (1 - (n - lo) / Math.max(1, hi - lo)) * (H - 2 * pad);
  const hp = hover !== null ? points[hover] : null;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <svg className="chart-svg" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={label} tabIndex={0}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))); }}
        onMouseLeave={() => setHover(null)} onFocus={() => setHover(points.length - 1)} onBlur={() => setHover(null)}>
        <path d={points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.n).toFixed(1)}`).join("")} fill="none" stroke="var(--acc)" strokeWidth={2} strokeLinejoin="round" />
        {hp && <circle cx={x(hover!)} cy={y(hp.n)} r={4} fill="var(--acc)" stroke="var(--panel)" strokeWidth={2} />}
      </svg>
      {hp && <div className="chart-tip" style={{ ...tipAt(x(hover!) / width, 0), width: 170 }}>{new Date(hp.t * 1000).toUTCString().slice(5, 16)}: {hp.n.toLocaleString("en-US")} holders</div>}
    </div>
  );
}
