"use client";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "./Tooltip";
import { useChartTable } from "./ChartTable";

const money = (v: number, sign = true) => `${sign ? (v < 0 ? "−" : "+") : v < 0 ? "−" : ""}$${Math.abs(v) >= 1e9 ? `${(Math.abs(v) / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `${(Math.abs(v) / 1e6).toFixed(1)}M` : `${(Math.abs(v) / 1e3).toFixed(0)}k`}`;
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const price = (v: number) => `$${v >= 100 ? v.toFixed(0) : v.toFixed(2)}`;
/* date labels (9 December 2026): as many as fit (about 56 px each), and the last one never on top of the one before */
const LABEL_W = 56;
const labelEvery = (n: number, plotW: number, most: number) => Math.max(1, Math.ceil(n / Math.max(2, Math.min(most, Math.floor(plotW / LABEL_W)))));
const showLabel = (i: number, n: number, every: number) => i === n - 1 || (i % every === 0 && n - 1 - i >= Math.max(1, every * 0.7));
/* the tooltip beside the pointer on a wide chart; on a narrow one above it, kept inside the card */
const tipStyle = (mx: number, my: number, w: number, h: number, tipW: number, tipH: number): React.CSSProperties => w < 560
  ? { left: Math.max(0, Math.min(mx - tipW / 2, w - tipW)), top: Math.max(0, my - tipH - 14) }
  : { left: mx > w - tipW - 50 ? mx - 16 : mx + 16, top: Math.max(0, Math.min(my - 20, h - tipH)), transform: mx > w - tipW - 50 ? "translateX(-100%)" : undefined };

export type FlowDay = { date: string; value: number | null; reason?: string };
const RANGE_DAYS = { "30D": 30 } as const;
type Range = keyof typeof RANGE_DAYS | "ALL";

/** Round axis steps: the smallest 1/2/5 × 10^k step that splits max into at most four parts. */
function niceStep(max: number) {
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}
/** A round price step (1, 2, 2.5, 5 × 10^k) so that n steps from a round floor cover [lo, hi]: the right axis then
 * shares the left axis's grid lines. */
function priceAxis(lo: number, hi: number, n: number) {
  const mag = 10 ** Math.floor(Math.log10(Math.max(1e-9, (hi - lo) / n)));
  for (const m of [1, 2, 2.5, 5, 10, 20, 25, 50]) {
    const step = m * mag, base = Math.floor(lo / step) * step;
    if (base + n * step >= hi) return { base, step };
  }
  return { base: lo, step: (hi - lo) / n };
}

/**
 * Daily net flows of all funds (bars) with the SOL price (line, right axis), over a chosen range. A published 0 (every
 * fund reported no flows, SoSoValue "Update completed") is a thin line on zero; only a day not published (missing, or a
 * copy of the day before) is a hatched gap (8 December 2026). Ranges: only those the stored
 * days cover; "ALL" = from the first stored day. Hover: a crosshair and a tooltip that follow the pointer.
 */
export function EtfFlowChart({ days, prices, funds, head }: { days: FlowDay[]; prices: Record<string, number>; funds: number; head: React.ReactNode }) {
  const lastT = days.length ? Date.parse(days.at(-1)!.date) : 0;
  const span = days.length ? (lastT - Date.parse(days[0].date)) / 86_400_000 : 0;
  const ranges: Range[] = span > RANGE_DAYS["30D"] ? ["30D", "ALL"] : ["ALL"];
  const [range, setRange] = useState<Range>(ranges[0]);
  const { table, toggle } = useChartTable();
  const shown = range === "ALL" ? days : days.filter((d) => Date.parse(d.date) > lastT - RANGE_DAYS[range] * 86_400_000);
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1000);
  const [hover, setHover] = useState<{ i: number; mx: number; my: number } | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  const H = 320, L = 64, R = 56, T = 12, B = 26, plotW = w - L - R, plotH = H - T - B;
  const vals = shown.flatMap((d) => (d.value === null ? [] : [d.value]));
  const step = niceStep(Math.max(1, ...vals.map(Math.abs)));
  const top = Math.max(step, Math.ceil(Math.max(0, ...vals) / step) * step), bottom = Math.min(0, Math.floor(Math.min(0, ...vals) / step) * step);
  const nSteps = Math.round((top - bottom) / step);
  const y = (v: number) => T + ((top - v) / (top - bottom)) * plotH;
  const slot = plotW / Math.max(1, shown.length), bw = Math.max(2, Math.min(28, slot * 0.62));
  const x = (i: number) => L + slot * i + slot / 2;
  const ps = shown.map((d) => prices[d.date] ?? null);
  const pv = ps.filter((v): v is number => v !== null);
  const pa = pv.length ? priceAxis(Math.min(...pv), Math.max(...pv), nSteps) : { base: 0, step: 1 };
  const pTop = pa.base + nSteps * pa.step;
  const py = (v: number) => T + ((pTop - v) / (pTop - pa.base || 1)) * plotH;
  const line = ps.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${py(v).toFixed(1)}`)).filter(Boolean).join(" ");
  const ticks = Array.from({ length: nSteps + 1 }, (_, k) => k);
  const xEvery = labelEvery(shown.length, plotW, 8);
  const gap = (reason?: string) => `not published${reason === "duplicate" ? " (copy of the day before)" : ""}`;
  const pLabel = (v: number) => `$${pa.step % 1 ? v.toFixed(1) : v.toFixed(0)}`;

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const i = Math.floor((mx - L) / slot);
    setHover(i >= 0 && i < shown.length && my >= T && my <= T + plotH ? { i, mx, my } : null);
  };
  const h = hover ? shown[hover.i] : null, hp = hover ? ps[hover.i] : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="section-head etf-head">{head}
        <span className="etf-head-right"><div className="seg">{ranges.map((r) => <button key={r} data-on={r === range} onClick={() => setRange(r)}>{r}</button>)}</div>{toggle}</span>
      </div>
      {table && (
        <div className="tbl-scroll" style={{ maxHeight: 420, overflowY: "auto" }}><table className="table" style={{ fontSize: 12.5 }}>
          <thead><tr><th>Date</th><th style={{ textAlign: "right" }}>Net flow</th><th>SOL price</th></tr></thead>
          <tbody>{[...shown].reverse().map((d) => (
            <tr key={d.date} style={{ cursor: "default" }}><td>{day(d.date)}</td><td style={{ textAlign: "right" }} className={d.value && d.value > 0 ? "up" : d.value && d.value < 0 ? "down" : ""}>{d.value === null ? gap(d.reason) : d.value === 0 ? "$0 (no flows)" : money(d.value)}</td><td>{prices[d.date] !== undefined ? price(prices[d.date]) : "–"}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <div ref={ref} style={{ position: "relative", height: H, display: table ? "none" : undefined }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label="Daily net flows of US spot SOL ETFs with the SOL price">
          <defs><pattern id="etf-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="var(--line)" /></pattern></defs>
          {ticks.map((k) => {
            const v = bottom + k * step, gy = y(v);
            return (<g key={k}>
              <line x1={L} x2={L + plotW} y1={gy} y2={gy} stroke="var(--line)" strokeDasharray={v === 0 ? undefined : "2 4"} />
              <text x={L - 8} y={gy + 4} textAnchor="end" className="etf-ax">{v === 0 ? "$0" : money(v)}</text>
              {pv.length > 0 && <text x={L + plotW + 8} y={gy + 4} className="etf-ax">{pLabel(pa.base + (nSteps - (top - v) / step) * pa.step)}</text>}
            </g>);
          })}
          {shown.map((d, i) => d.value === null
            ? <rect key={d.date} x={x(i) - bw / 2} y={y(0) - 10} width={bw} height={20} rx={3} fill="url(#etf-hatch)" stroke="var(--line)" strokeDasharray="2 2" />
            : d.value === 0
              ? <rect key={d.date} x={x(i) - bw / 2} y={y(0) - 1} width={bw} height={2} rx={1} fill="var(--muted)" opacity={hover && hover.i !== i ? 0.55 : 1} />
              : <rect key={d.date} x={x(i) - bw / 2} y={d.value >= 0 ? y(d.value) : y(0)} width={bw} height={Math.max(2, Math.abs(y(d.value) - y(0)))} rx={3} fill={d.value >= 0 ? "var(--up)" : "var(--down)"} opacity={hover && hover.i !== i ? 0.55 : 1} />)}
          {line && <polyline points={line} fill="none" stroke="var(--etf-price)" strokeWidth={2} strokeLinejoin="round" />}
          {ps.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={py(v)} r={hover?.i === i ? 4 : 2.5} fill="var(--etf-price)" stroke={hover?.i === i ? "var(--panel)" : "none"} strokeWidth={2} />))}
          {hover && <>
            <line x1={x(hover.i)} x2={x(hover.i)} y1={T} y2={T + plotH} stroke="var(--dim)" strokeDasharray="3 3" strokeWidth={1} />
            <line x1={L} x2={L + plotW} y1={hover.my} y2={hover.my} stroke="var(--dim)" strokeDasharray="3 3" strokeWidth={1} />
          </>}
          {shown.map((d, i) => (showLabel(i, shown.length, xEvery) ? <text key={d.date} x={x(i)} y={H - 6} textAnchor="middle" className="etf-ax">{day(d.date)}</text> : null))}
        </svg>
        {hover && h && (
          <div className="etf-tip" style={tipStyle(hover.mx, hover.my, w, H, 170, 90)}>
            <b>{day(h.date)}</b>
            {h.value === null
              ? <span style={{ color: "var(--text2)" }}>{gap(h.reason)}</span>
              : <span className="etf-tip-row"><span>Net flow</span><b className={h.value > 0 ? "up" : h.value < 0 ? "down" : ""}>{h.value === 0 ? "$0 (no flows)" : money(h.value)}</b></span>}
            {hp !== null && <span className="etf-tip-row"><span><i style={{ background: "var(--etf-price)" }} />SOL price</span><b>{price(hp)}</b></span>}
          </div>
        )}
      </div>
      <div className="etf-legend" style={{ display: table ? "none" : undefined }}>
        <span><i style={{ background: "var(--up)" }} />Inflow</span>
        <span><i style={{ background: "var(--down)" }} />Outflow</span>
        <span><i style={{ height: 2, background: "var(--muted)" }} />No flows (zero)</span>
        <span><i style={{ background: "repeating-linear-gradient(45deg, var(--muted) 0 2px, transparent 2px 4px)" }} />Not published</span>
        <span><i style={{ height: 2, background: "var(--etf-price)" }} />SOL price (right axis)</span>
      </div>
    </div>
  );
}

export type FundRow = {
  ticker: string; name: string; exchange: string; assets: number | null; share: number | null;
  valueTraded: number | null; volume: number | null; premDsc: number | null;
  flows: Array<{ date: string; value: number | null; reason?: string }>;
  /** flow on the last published day (the KPI "Net flow · last day", a 0 included), or null when none */
  lastFlow: { date: string; value: number | null; reason?: string } | null;
};

/** The funds: "Overview" (assets, trading) or "Inflows / Outflows" (the last published days, a 0 included). */
export function EtfFundTable({ rows, flowDate, head }: { rows: FundRow[]; funds: number; flowDate: string | null; head: React.ReactNode }) {
  const [tab, setTab] = useState<"overview" | "flows">("overview");
  const dates = rows[0]?.flows.map((f) => f.date) ?? [];
  const flowCell = (f: { value: number | null; reason?: string }) => f.value === null
    ? <Tooltip text={`not published${f.reason === "duplicate" ? " (copy of the day before)" : ""}`}><span tabIndex={0} style={{ color: "var(--dim)" }}>–</span></Tooltip>
    : <span className={f.value > 0 ? "up" : f.value < 0 ? "down" : ""}>{f.value === 0 ? "$0" : money(f.value)}</span>;
  const pctOf = (v: number | null) => (v === null ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(2)}%`);
  const fund = (r: FundRow) => <td style={{ textAlign: "left" }}>{r.name}{r.exchange && <span className="etf-sub">{r.exchange}</span>}</td>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="section-head etf-head">{head}
        <div className="seg" style={{ marginLeft: "auto" }}>
          <button data-on={tab === "overview"} onClick={() => setTab("overview")}>Overview</button>
          <button data-on={tab === "flows"} onClick={() => setTab("flows")}>Inflows / Outflows</button>
        </div>
      </div>
      <div className="tbl-scroll">
        {tab === "overview" ? (
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Ticker</th><th>Fund</th><th>{flowDate ? `Flow · ${day(flowDate)}` : "Flow"}</th><th>Net assets</th><th>Share</th><th>Value traded</th><th>Volume (shares)</th><th>Premium / discount</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.ticker} style={{ cursor: "default" }}>
                <td><b>{r.ticker}</b></td>{fund(r)}
                <td>{r.lastFlow ? flowCell(r.lastFlow) : "–"}</td>
                <td>{r.assets !== null ? money(r.assets, false) : "–"}</td><td>{r.share !== null ? `${r.share.toFixed(1)}%` : "–"}</td>
                <td>{r.valueTraded !== null ? money(r.valueTraded, false) : "–"}</td><td>{r.volume !== null ? Math.round(r.volume).toLocaleString("en-US") : "–"}</td><td>{pctOf(r.premDsc)}</td>
              </tr>))}</tbody>
          </table>
        ) : (
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Ticker</th><th>Fund</th>{dates.map((d) => <th key={d}>{day(d)}</th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.ticker} style={{ cursor: "default" }}><td><b>{r.ticker}</b></td>{fund(r)}{r.flows.map((f) => <td key={f.date}>{flowCell(f)}</td>)}</tr>))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const LAUNCH_RANGES = [7, 14, 21, 30] as const;
/** A UTC day of the launches chart: launches per 24 h of the windows dated on it, or null when no window covers it. */
export type { LaunchDay } from "@/lib/core/launch-days";
import type { LaunchDay } from "@/lib/core/launch-days";
const utcTime = (iso: string) => `${day(iso)} ${iso.slice(11, 16)}`;
/**
 * Launches indexed per UTC day (estimate from the sampled windows): bars with a date axis and a count axis, a crosshair
 * and a tooltip that follow the pointer, and ranges of 7 to 30 days. A range longer than the stored days is locked
 * ("not enough days yet"). Faded bars: rebuilt later, undercounts older days.
 */
export function LaunchBars({ days, head }: { days: LaunchDay[]; head: React.ReactNode }) {
  const lastT = days.length ? Date.parse(days.at(-1)!.date) : 0;
  const covered = days.length ? Math.round((lastT - Date.parse(days[0].date)) / 86_400_000) + 1 : 0;
  const open = LAUNCH_RANGES.filter((n) => n <= covered);
  const [range, setRange] = useState<number>(open.at(-1) ?? LAUNCH_RANGES[0]);
  const { table, toggle } = useChartTable();
  const shown = days.filter((d) => Date.parse(d.date) > lastT - range * 86_400_000);
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1000);
  const [hover, setHover] = useState<{ i: number; mx: number; my: number } | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  const H = 240, L = 56, R = 16, T = 12, B = 26, plotW = w - L - R, plotH = H - T - B;
  const vals = shown.flatMap((d) => (d.launches === null ? [] : [d.launches]));
  const step = niceStep(Math.max(1, ...vals));
  const top = Math.max(step, Math.ceil(Math.max(0, ...vals) / step) * step);
  const nSteps = Math.round(top / step);
  const y = (v: number) => T + ((top - v) / top) * plotH;
  const slot = plotW / Math.max(1, shown.length), bw = Math.max(3, Math.min(34, slot * 0.62));
  const x = (i: number) => L + slot * i + slot / 2;
  const xEvery = labelEvery(shown.length, plotW, 10);
  const count = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : String(v));
  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const i = Math.floor((mx - L) / slot);
    setHover(i >= 0 && i < shown.length && my >= T && my <= T + plotH ? { i, mx, my } : null);
  };
  const h = hover && shown[hover.i].launches !== null ? shown[hover.i] : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="section-head etf-head">{head}
        <span className="etf-head-right"><div className="seg">{LAUNCH_RANGES.map((n) => n <= covered
          ? <button key={n} data-on={n === range} onClick={() => setRange(n)}>{`${n}D`}</button>
          : <Tooltip key={n} text="not enough days yet"><button disabled aria-disabled style={{ opacity: 0.4, cursor: "not-allowed" }}>{`${n}D`}</button></Tooltip>)}</div>{toggle}</span>
      </div>
      {table && (
        <div className="tbl-scroll"><table className="table" style={{ fontSize: 12.5 }}>
          <thead><tr><th>Date (UTC)</th><th style={{ textAlign: "right" }}>Launches per 24 h</th><th>Capture windows</th></tr></thead>
          <tbody>{[...shown].reverse().map((d) => (
            <tr key={d.date} style={{ cursor: "default" }}><td>{day(d.date)}</td><td style={{ textAlign: "right" }}>{d.launches === null ? "no window" : `~${d.launches.toLocaleString("en-US")}${d.kind === "backfill" ? " (rebuilt)" : ""}`}</td><td>{d.windows.map((v) => `${utcTime(v.from)}–${utcTime(v.to)}`).join(", ") || "–"}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <div ref={ref} style={{ position: "relative", height: H, display: table ? "none" : undefined }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label="Memecoin launches indexed per day">
          {Array.from({ length: nSteps + 1 }, (_, k) => k * step).map((v) => (
            <g key={v}>
              <line x1={L} x2={L + plotW} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray={v === 0 ? undefined : "2 4"} />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" className="etf-ax">{count(v)}</text>
            </g>
          ))}
          {shown.map((d, i) => d.launches === null ? null : <rect key={d.date} x={x(i) - bw / 2} y={y(d.launches)} width={bw} height={Math.max(2, y(0) - y(d.launches))} rx={3} fill="var(--acc)" opacity={(d.kind === "backfill" ? 0.45 : 0.9) * (hover && hover.i !== i ? 0.6 : 1)} />)}
          {hover && <>
            <line x1={x(hover.i)} x2={x(hover.i)} y1={T} y2={T + plotH} stroke="var(--dim)" strokeDasharray="3 3" strokeWidth={1} />
            <line x1={L} x2={L + plotW} y1={hover.my} y2={hover.my} stroke="var(--dim)" strokeDasharray="3 3" strokeWidth={1} />
          </>}
          {shown.map((d, i) => (showLabel(i, shown.length, xEvery) ? <text key={d.date} x={x(i)} y={H - 6} textAnchor="middle" className="etf-ax">{day(d.date)}</text> : null))}
        </svg>
        {hover && h && (
          <div className="etf-tip" style={tipStyle(hover.mx, hover.my, w, H, 190, 80)}>
            <b>{day(h.date)}</b>
            <span className="etf-tip-row"><span><i style={{ background: "var(--acc)" }} />Launches per 24 h</span><b>{`~${h.launches!.toLocaleString("en-US")}`}</b></span>
            {h.windows.map((v) => <span key={v.from} style={{ color: "var(--text2)" }}>{`window ${utcTime(v.from)} – ${utcTime(v.to)} UTC`}</span>)}
            {h.kind === "backfill" && <span style={{ color: "var(--text2)", maxWidth: 220, whiteSpace: "normal" }}>Rebuilt later: undercounts older days.</span>}
          </div>
        )}
      </div>
    </div>
  );
}
