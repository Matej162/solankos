"use client";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "./Tooltip";

const money = (v: number, sign = true) => `${sign ? (v < 0 ? "−" : "+") : v < 0 ? "−" : ""}$${Math.abs(v) >= 1e9 ? `${(Math.abs(v) / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `${(Math.abs(v) / 1e6).toFixed(1)}M` : `${(Math.abs(v) / 1e3).toFixed(0)}k`}`;
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const price = (v: number) => `$${v >= 100 ? v.toFixed(0) : v.toFixed(2)}`;

export type FlowDay = { date: string; value: number | null; reason?: string };
const RANGE_DAYS = { "30D": 30 } as const;
type Range = keyof typeof RANGE_DAYS | "ALL";

/** Round axis steps: the smallest 1/2/5 × 10^k step that splits max into at most four parts. */
function niceStep(max: number) {
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

/**
 * Daily net flows of all funds (bars) with the SOL price (line, right axis), over a chosen range. A day every fund
 * reported 0, or a day not published, is a hatched gap, never a zero bar (3 December 2026). Ranges: only those the stored
 * days cover; "ALL" = from the first stored day.
 */
export function EtfFlowChart({ days, prices, funds }: { days: FlowDay[]; prices: Record<string, number>; funds: number }) {
  const lastT = days.length ? Date.parse(days.at(-1)!.date) : 0;
  const span = days.length ? (lastT - Date.parse(days[0].date)) / 86_400_000 : 0;
  const ranges: Range[] = span > RANGE_DAYS["30D"] ? ["30D", "ALL"] : ["ALL"];
  const [range, setRange] = useState<Range>(ranges[0]);
  const shown = range === "ALL" ? days : days.filter((d) => Date.parse(d.date) > lastT - RANGE_DAYS[range] * 86_400_000);
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1000);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, e.contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  const H = 300, L = 64, R = 56, T = 12, B = 26, plotW = w - L - R, plotH = H - T - B;
  const vals = shown.flatMap((d) => (d.value === null ? [] : [d.value]));
  const step = niceStep(Math.max(1, ...vals.map(Math.abs)));
  const top = Math.max(step, Math.ceil(Math.max(0, ...vals) / step) * step), bottom = Math.min(0, Math.floor(Math.min(0, ...vals) / step) * step);
  const y = (v: number) => T + ((top - v) / (top - bottom)) * plotH;
  const slot = plotW / Math.max(1, shown.length), bw = Math.max(2, Math.min(28, slot * 0.62));
  const x = (i: number) => L + slot * i + slot / 2;
  const ps = shown.map((d) => prices[d.date] ?? null);
  const pv = ps.filter((v): v is number => v !== null);
  const pLo = pv.length ? Math.min(...pv) * 0.97 : 0, pHi = pv.length ? Math.max(...pv) * 1.03 : 1;
  const py = (v: number) => T + ((pHi - v) / (pHi - pLo || 1)) * plotH;
  const line = ps.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${py(v).toFixed(1)}`)).filter(Boolean).join(" ");
  const yTicks: number[] = []; for (let v = bottom; v <= top + 1e-9; v += step) yTicks.push(v);
  const pTicks = pv.length ? [0, 1, 2, 3].map((k) => pLo + ((pHi - pLo) * k) / 3) : [];
  const xEvery = Math.max(1, Math.ceil(shown.length / 8));
  const gap = (reason?: string) => (reason === "all_zero" ? `all ${funds} funds reported 0 (a gap)` : `not published${reason === "duplicate" ? " (copy of the day before)" : ""}`);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="etf-range seg" style={{ alignSelf: "flex-end" }}>
        {ranges.map((r) => <button key={r} data-on={r === range} onClick={() => setRange(r)}>{r}</button>)}
      </div>
      <div ref={ref} style={{ position: "relative", height: H }}>
        <svg width={w} height={H} role="img" aria-label="Daily net flows of US spot SOL ETFs with the SOL price">
          <defs><pattern id="etf-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="var(--line)" /></pattern></defs>
          {yTicks.map((v) => (<g key={v}><line x1={L} x2={L + plotW} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray={v === 0 ? undefined : "2 4"} /><text x={L - 8} y={y(v) + 4} textAnchor="end" className="etf-ax">{v === 0 ? "$0" : money(v)}</text></g>))}
          {pTicks.map((v, i) => <text key={i} x={L + plotW + 8} y={py(v) + 4} className="etf-ax etf-ax-price">{price(v)}</text>)}
          {shown.map((d, i) => d.value === null
            ? <rect key={d.date} x={x(i) - bw / 2} y={y(0) - 10} width={bw} height={20} rx={3} fill="url(#etf-hatch)" stroke="var(--line)" strokeDasharray="2 2" />
            : <rect key={d.date} x={x(i) - bw / 2} y={d.value >= 0 ? y(d.value) : y(0)} width={bw} height={Math.max(2, Math.abs(y(d.value) - y(0)))} rx={3} fill={d.value >= 0 ? "var(--up)" : "var(--down)"} />)}
          {line && <polyline points={line} fill="none" stroke="var(--etf-price)" strokeWidth={2} strokeLinejoin="round" />}
          {ps.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={py(v)} r={2.5} fill="var(--etf-price)" />))}
          {shown.map((d, i) => (i % xEvery === 0 || i === shown.length - 1 ? <text key={d.date} x={x(i)} y={H - 6} textAnchor="middle" className="etf-ax">{day(d.date)}</text> : null))}
        </svg>
        <div style={{ position: "absolute", left: L, top: T, width: plotW, height: plotH, display: "grid", gridTemplateColumns: `repeat(${shown.length}, 1fr)` }}>
          {shown.map((d, i) => (
            <Tooltip key={d.date} text={<>{day(d.date)}: {d.value === null ? gap(d.reason) : money(d.value)}{ps[i] !== null ? ` · SOL ${price(ps[i]!)}` : ""}</>}>
              <div tabIndex={0} style={{ width: "100%", height: plotH }} />
            </Tooltip>
          ))}
        </div>
      </div>
      <div className="etf-legend">
        <span><i style={{ background: "var(--up)" }} />Inflow</span>
        <span><i style={{ background: "var(--down)" }} />Outflow</span>
        <span><i style={{ background: "repeating-linear-gradient(45deg, var(--muted) 0 2px, transparent 2px 4px)" }} />Gap: all funds reported 0, or not published</span>
        <span><i style={{ height: 2, background: "var(--etf-price)" }} />SOL price (right axis)</span>
      </div>
    </div>
  );
}

export type FundRow = {
  ticker: string; name: string; exchange: string; assets: number | null; share: number | null;
  valueTraded: number | null; volume: number | null; premDsc: number | null;
  flows: Array<{ date: string; value: number | null; reason?: string }>;
  /** flow on the last day with published flows (the KPI "Net flow · last day"), or null when none */
  lastFlow: { date: string; value: number | null; reason?: string } | null;
};

/** The funds: "Overview" (assets, trading) or "Inflows / Outflows" (the last trading days' flows). */
export function EtfFundTable({ rows, funds, flowDate }: { rows: FundRow[]; funds: number; flowDate: string | null }) {
  const [tab, setTab] = useState<"overview" | "flows">("overview");
  const dates = rows[0]?.flows.map((f) => f.date) ?? [];
  const flowCell = (f: FundRow["flows"][number]) => f.value === null
    ? <span style={{ color: "var(--dim)" }}>{f.reason === "all_zero" ? "gap" : "not published"}</span>
    : <span className={f.value > 0 ? "up" : f.value < 0 ? "down" : ""}>{f.value === 0 ? "0" : money(f.value)}</span>;
  const pctOf = (v: number | null) => (v === null ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(2)}%`);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="seg" style={{ alignSelf: "flex-start" }}>
        <button data-on={tab === "overview"} onClick={() => setTab("overview")}>Overview</button>
        <button data-on={tab === "flows"} onClick={() => setTab("flows")}>Inflows / Outflows</button>
      </div>
      <div style={{ overflowX: "auto" }}>
        {tab === "overview" ? (
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Ticker</th><th>Fund</th><th>Exchange</th><th>{flowDate ? `Flow · ${day(flowDate)}` : "Flow"}</th><th>Net assets</th><th>Share</th><th>Value traded</th><th>Volume (shares)</th><th>Premium / discount</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.ticker} style={{ cursor: "default" }}>
                <td><b>{r.ticker}</b></td><td style={{ textAlign: "left" }}>{r.name}</td><td style={{ textAlign: "left", color: "var(--text2)" }}>{r.exchange}</td>
                <td>{r.lastFlow ? flowCell(r.lastFlow) : "–"}</td>
                <td>{r.assets !== null ? money(r.assets, false) : "–"}</td><td>{r.share !== null ? `${r.share.toFixed(1)}%` : "–"}</td>
                <td>{r.valueTraded !== null ? money(r.valueTraded, false) : "–"}</td><td>{r.volume !== null ? Math.round(r.volume).toLocaleString("en-US") : "–"}</td><td>{pctOf(r.premDsc)}</td>
              </tr>))}</tbody>
          </table>
        ) : (
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Ticker</th><th>Fund</th>{dates.map((d) => <th key={d}>{day(d)}</th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.ticker} style={{ cursor: "default" }}><td><b>{r.ticker}</b></td><td style={{ textAlign: "left" }}>{r.name}</td>{r.flows.map((f) => <td key={f.date}>{flowCell(f)}</td>)}</tr>))}</tbody>
          </table>
        )}
      </div>
      <span className="src">{tab === "overview" ? `Flow: the last day with published flows, as in the KPI above; other columns: the latest stored day per fund. A flow of 0 is real when another fund reported that day; a day all ${funds} funds reported 0 is a gap.` : `Last ${dates.length} trading days stored. A gap: all ${funds} funds reported 0 that day; not published: missing or a copy of the day before.`}</span>
    </div>
  );
}

/** Launches indexed per day (estimate from the sampled windows), bars. */
export function LaunchBars({ days }: { days: Array<{ date: string; launches: number; kind: string }> }) {
  const max = Math.max(1, ...days.map((d) => d.launches));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, gap: 3, alignItems: "end", height: 150, borderBottom: "1px solid var(--line)" }} role="img" aria-label="Memecoin launches indexed per day">
        {days.map((d) => (
          <Tooltip key={d.date} text={<>{day(d.date)}: ~{d.launches.toLocaleString("en-US")} launches indexed{d.kind === "backfill" ? " (rebuilt later: undercounts older days)" : ""}</>}>
            <div tabIndex={0} style={{ width: "100%", height: Math.max(2, (d.launches / max) * 146), background: "var(--acc)", opacity: d.kind === "backfill" ? 0.45 : 0.9, borderRadius: "3px 3px 0 0" }} />
          </Tooltip>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }} className="mono"><span style={{ fontSize: 10.5, color: "var(--dim)" }}>{days[0] ? day(days[0].date) : ""}</span><span style={{ fontSize: 10.5, color: "var(--dim)" }}>{days.at(-1) ? day(days.at(-1)!.date) : ""}</span></div>
    </div>
  );
}
