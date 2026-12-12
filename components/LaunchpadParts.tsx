"use client";
import { LaunchpadMark, LaunchpadLabel } from "@/components/LaunchpadMark";
import { measuredLead, measuredShort, type MeasuredSummary } from "@/lib/core/graduation-measured";
import { useState } from "react";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { fmtLiquidity, medianOf } from "@/lib/core/liquidity";
import { SurvivalChart, type Curve } from "./SurvivalChart";
import { Info } from "./Tooltip";
import { MIN_ALIVE } from "@/lib/core/best";
import { reaches7d } from "@/lib/time-axis";

type Row = {
  launchpad: string; sampled: number; launchesPerDay: number | null; everAlivePct: number; medianAliveHours: number | null;
  /* null: fewer than MIN_ALIVE tokens alive at 24 h (aliveSoFar[24] of them) */
  alive24h: { survival: number; atRisk: number } | null; aliveSoFar?: Record<number, number>; graduated: { k: number; n: number; share?: number } | null;
};
const hrs = (h: number | null) => (h === null ? "–" : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
const big = (v: number) => Math.round(v).toLocaleString("en-US");

/* column heads (Matej, 7 December 2026): plain names, the definitions in "i" */
const HEADS: Array<[string, string]> = [
  ["Sampled", "Tokens in our daily random sample from this launchpad (daily capture and catch-ups)."],
  ["Launches / day", "New pools CoinGecko indexes per day for this launchpad: the mean over our daily captures."],
  ["Ever alive", "Share of sampled tokens that ever had a real market under the chosen definition, weighted by launches per capture day."],
  ["Alive 24 h", "Share alive at 24 h (Kaplan–Meier); then the tokens still observed and alive at 24 h. “–” while fewer than 5 are, with how many so far."],
  ["Median life", "Among tokens that ever had a real market, the age by which half were dead."],
  ["Graduated", "Share whose graduation status was read at 24 h or older, weighted by launches; graduated of read in brackets."],
];

/**
 * The launchpad whose curve differs most from all launches (weighted): mean absolute gap over the hours both curves
 * show. pump.fun is left out (about nine tenths of the weight, so its line is nearly the all-launches line). Falls back to the first row.
 */
function mostDifferent(rows: Row[], curves: Curve[], all: Curve) {
  let best: { lp: string; gap: number } | null = null;
  for (const r of rows) {
    if (r.launchpad === "pump-fun") continue;
    const c = curves.find((x) => x.launchpad === r.launchpad);
    if (!c) continue;
    /* only points the chart draws: from 1 h, with 5 tokens alive behind them */
    const shared = c.points.filter((p) => p.hours >= 1 && p.atRisk >= 5).map((p) => ({ p, a: all.points.find((q) => q.hours === p.hours) })).filter((x) => x.a);
    if (shared.length < 2) continue;
    const gap = shared.reduce((s, x) => s + Math.abs(x.p.survival - x.a!.survival), 0) / shared.length;
    if (!best || gap > best.gap) best = { lp: r.launchpad, gap };
  }
  return best?.lp ?? rows[0]?.launchpad ?? "pump-fun";
}

/** League table; a click on a row shows that launchpad's survival curve against all launches (weighted). */
export function League({ rows, curves, all, indexed }: { rows: Row[]; curves: Curve[]; all: Curve; indexed: number }) {
  const [sel, setSel] = useState(() => mostDifferent(rows, curves, all));
  const curve = curves.find((c) => c.launchpad === sel);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="tbl-scroll">
        <table className="table lp-league" style={{ fontSize: 13 }}>
          <thead><tr><th>Launchpad</th>{HEADS.map(([h, i]) => <th key={h}><span className="lp-th">{h}<Info text={i} /></span></th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.launchpad} onClick={() => setSel(r.launchpad)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") setSel(r.launchpad); }} style={{ background: r.launchpad === sel ? "var(--chip)" : undefined }} aria-selected={r.launchpad === sel}>
                <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><LaunchpadMark id={r.launchpad} /><b>{launchpadName(r.launchpad)}</b></span></td>
                <td style={{ textAlign: "right" }}>{r.sampled.toLocaleString("en-US")}</td>
                <td>{r.launchesPerDay ? `~${Math.round(r.launchesPerDay).toLocaleString("en-US")}` : "–"}</td>
                <td>{r.everAlivePct.toFixed(1)}%</td>
                <td>{r.alive24h ? <>{pct(r.alive24h.survival)} <span style={{ color: "var(--dim)", fontSize: 11 }}>· {r.alive24h.atRisk.toLocaleString("en-US")} alive</span></> : <span title={`too few tokens observed this long yet (${r.aliveSoFar?.[24] ?? 0} so far)`}>– <span style={{ color: "var(--dim)", fontSize: 11 }}>({r.aliveSoFar?.[24] ?? 0} so far)</span></span>}</td>
                <td>{hrs(r.medianAliveHours)}</td>
                <td>{r.graduated ? `${pct(r.graduated.share ?? r.graduated.k / Math.max(1, r.graduated.n))} (${r.graduated.k.toLocaleString("en-US")} of ${r.graduated.n.toLocaleString("en-US")})` : "–"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr style={{ cursor: "default" }}><td style={{ color: "var(--dim)" }}>All launches</td><td /><td>~{Math.round(indexed).toLocaleString("en-US")}</td><td colSpan={4} style={{ textAlign: "left", color: "var(--dim)", fontSize: 11.5 }}>launches / day, PumpSwap not counted</td></tr></tfoot>
        </table>
      </div>
      {(
        <div className="panel-pad" style={{ border: "1px solid var(--line)", borderRadius: "var(--radius-md)", display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="lp-chart-head"><b>{launchpadName(sel)} vs all launches (weighted)</b><Info text="Opens on the launchpad whose curve differs most from all launches; pump.fun is about nine tenths of the weight, so its line is nearly the all-launches line. Click a row to switch." /></span>
          {curve && curve.points.some((q) => q.hours >= 1 && q.atRisk >= MIN_ALIVE)
            ? <SurvivalChart curves={[curve, { ...all, launchpad: "all" }]} height={260} allow7d={reaches7d(curves, MIN_ALIVE)} />
            : <p className="section-note" style={{ margin: 0, padding: "28px 0", textAlign: "center" }}>{`No curve for ${launchpadName(sel)} yet: fewer than ${MIN_ALIVE} of its ${(curve?.pools ?? rows.find((r) => r.launchpad === sel)?.sampled ?? 0).toLocaleString("en-US")} sampled tokens were alive at 1 h. Click another row.`}</p>}
        </div>
      )}
    </div>
  );
}

type Dot = { launchpad: string; reserve: number };
/* the axis (Design): $0 … $100k on a log scale; under 10 cents sits at the left edge ("$0"), over $100k at the right */
const AX_LO = 0.1, AX_HI = 1e5;
const TICKS: Array<[number, string]> = [[0.1, "$0"], [1, "$1"], [10, "$10"], [100, "$100"], [1e3, "$1k"], [1e4, "$10k"], [1e5, "$100k"]];
/* 2–98 % of the track, so the edge dots stay on it */
const ax = (v: number) => Math.round((2 + ((Math.log10(Math.min(AX_HI, Math.max(AX_LO, v))) - Math.log10(AX_LO)) / (Math.log10(AX_HI) - Math.log10(AX_LO))) * 96) * 100) / 100;

/** Liquidity of each graduate's new pool (Design's rows): grey track, dots, white median tick, median on the right. */
export function GraduationTheater({ dots }: { dots: Dot[] }) {
  const lps = [...new Set(dots.map((d) => d.launchpad))].sort((a, b) => (medianOf(dots.filter((d) => d.launchpad === b).map((d) => d.reserve)) ?? 0) - (medianOf(dots.filter((d) => d.launchpad === a).map((d) => d.reserve)) ?? 0));
  return (
    <div className="lp-theater">
      {lps.map((lp) => {
        const values = dots.filter((d) => d.launchpad === lp).map((d) => d.reserve);
        const m = medianOf(values)!;
        return (
          <div className="lp-theater-row" key={lp}>
            <span className="lp-theater-name"><LaunchpadLabel id={lp} name={`${launchpadName(lp)} graduates`} /> <span className="mono">{`n=${big(values.length)}`}</span></span>
            <span className="lp-track" role="img" aria-label={`${launchpadName(lp)}: median ${fmtLiquidity(m)}`}>
              {values.map((v, i) => <span key={i} className="lp-pt" title={fmtLiquidity(v)} style={{ left: `${ax(v)}%`, top: `${30 + ((i * 37) % 41)}%`, background: launchpadColor(lp) }} />)}
              <span className="lp-median" style={{ left: `${ax(m)}%` }} />
            </span>
            <span className="mono lp-theater-median">{`median ${fmtLiquidity(m)}`}</span>
          </div>
        );
      })}
      <div className="lp-theater-row lp-axis">
        <span />
        <span className="lp-axis-ticks">{TICKS.map(([v, t], i) => <span key={t} className="mono" data-minor={i % 2 === 1 || undefined} style={{ left: `${ax(v)}%` }}>{t}</span>)}</span>
        <span />
      </div>
    </div>
  );
}

/* ---------- The graduation second ---------- */
export type GraduationSecond = {
  minGraduates: number;
  byLaunchpad: Array<{ launchpad: string; n: number; medianChangePct: number | null; doubled: number; medianGapMinutes: number | null; liquidity: { median: number | null; known: number; unknown: number } | null }>;
  example: { launchpad: string; name: string; address: string; migratedPool: string | null; graduatedAt: string; checked: boolean; changePct: number; minutes: Array<{ t: number; close: number; volume: number }>; graduationMinute: number } | null;
};
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v) >= 9.95 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}%`;
const gt = (pool: string) => `https://www.geckoterminal.com/solana/pools/${pool}`;

/** Minute closes around one real graduation, the graduation minute marked. */
function ExampleChart({ e }: { e: NonNullable<GraduationSecond["example"]> }) {
  const W = 100, H = 40;
  const ts = e.minutes.map((m) => m.t), cs = e.minutes.map((m) => m.close);
  const t0 = Math.min(...ts), t1 = Math.max(...ts), lo = Math.min(...cs) * 0.9, hi = Math.max(...cs) * 1.05;
  const x = (t: number) => Math.round(((t - t0) / Math.max(1, t1 - t0)) * W * 100) / 100;
  const y = (c: number) => Math.round((H - ((c - lo) / Math.max(1e-30, hi - lo)) * H) * 100) / 100;
  const line = e.minutes.map((m, i) => `${i ? "L" : "M"}${x(m.t)},${y(m.close)}`).join(" ");
  const gx = x(e.graduationMinute + 30);
  /* minute ticks (UTC): about five, on whole minutes, inside the series */
  const span = Math.max(60, t1 - t0), every = [1, 2, 5, 10, 15, 30, 60].find((mm) => span / (mm * 60) <= 5) ?? 60;
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / (every * 60)) * every * 60; t <= t1; t += every * 60) ticks.push(t);
  const hhmm = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
  const symbol = e.name.split(" / ")[0];
  return (
    <figure className="lp-example">
      <div className="lp-example-head"><span className="lp-example-kicker">Example</span><b>{`${symbol} · ${launchpadName(e.launchpad)}`}</b></div>
      <div className="lp-example-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${e.name}: minute closes around graduation`}>
          <line x1={gx} x2={gx} y1="0" y2={H} className="lp-grad-line" />
          <path d={line} className="lp-example-line" />
          {e.minutes.map((m) => <circle key={m.t} cx={x(m.t)} cy={y(m.close)} r="0.9" className="lp-example-pt"><title>{`${hhmm(m.t)} UTC · ${m.close.toPrecision(3)}`}</title></circle>)}
        </svg>
        <span className="lp-grad-label mono" style={{ left: `${gx}%` }}>graduation</span>
      </div>
      <div className="lp-example-axis mono" aria-hidden>{ticks.map((t, i) => { const at = x(t); return <span key={t} style={{ left: `${at}%`, transform: at < 8 ? "none" : at > 92 ? "translateX(-100%)" : undefined }}>{`${hhmm(t)}${i === ticks.length - 1 ? " UTC" : ""}`}</span>; })}</div>
      <figcaption className="mono">{`Example: ${e.checked ? "a graduate checked trade by trade" : "a typical graduate, closest to the median"} · ${symbol} · ${launchpadName(e.launchpad)} · minute closes, the line marks graduation (${e.graduatedAt.slice(0, 16).replace("T", " ")} UTC) · ${signed(e.changePct)} across it`}</figcaption>
      <span className="lp-links mono"><a href={gt(e.address)} target="_blank" rel="noreferrer">launch pool ↗</a>{e.migratedPool && <a href={gt(e.migratedPool)} target="_blank" rel="noreferrer">new pool ↗</a>}</span>
    </figure>
  );
}

/** pump.fun, measured once: the curve and the new pool read apart (lib/measured/graduation-measured.json). */
function Measured({ m }: { m: MeasuredSummary }) {
  const tile = (v: string | null, label: string, sub: string) => (
    <div><b>{m.enough && v !== null ? v : <span style={{ color: "var(--dim)" }}>too few yet</span>}</b><span>{label}</span>{m.enough && <span className="mono">{sub}</span>}</div>
  );
  return (
    <div className="lp-measured">
      <span className="lp-measured-head"><LaunchpadLabel id="pump-fun" name={<b>pump.fun, curve and new pool read apart</b>} /><span className="mono">{`measured ${m.measuredOn} · n=${big(m.completed)} completed curves`}</span></span>
      <div className="lp-measured-tiles">
        {tile(m.lastMinutePct !== null ? signed(m.lastMinutePct) : null, "last minute of the curve", "median")}
        {tile(`${big(m.doubled)} of ${big(m.completed)}`, "doubled in that minute", "k of n")}
        {tile(m.transitionPct !== null ? signed(m.transitionPct) : null, "curve → first PumpSwap price", `median · ${big(m.closeK)} of ${big(m.transitionN)} within ten percent`)}
      </div>
    </div>
  );
}

export function GraduationSecondCard({ d, m, graduates }: { d: GraduationSecond; m: MeasuredSummary; graduates?: React.ReactNode }) {
  const ok = (x?: { n: number }) => !!x && x.n >= d.minGraduates;
  const lead = measuredLead(m);
  const others = d.byLaunchpad.filter((x) => x.launchpad !== "pump-fun");
  const total = others.reduce((s, x) => s + x.n, 0);
  const empty = d.byLaunchpad.filter((x) => ["meteora-dbc", "bags-fm"].includes(x.launchpad) && ok(x) && x.liquidity && x.liquidity.median !== null);
  return (
    <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="section-head">
        <h2 className="section-title">The graduation second</h2>
        <Info text={`pump.fun: measured once on ${m.measuredOn}. For each of the ${m.graduates} pump.fun graduates in our sample we read the bonding curve and the new PumpSwap pool apart (two calls each). The curve's end is the high of its last traded minute: a curve completes at its highest price. The last minute is that end against the minute before; the move to PumpSwap is the first PumpSwap price against it. ${m.notCompleted} graduates are left out: their minute prices do not follow a pump.fun curve (they end below the curve's starting price)${m.graduates - m.read ? `; for ${m.graduates - m.read} the curve had fewer than two traded minutes in the half hour read` : ""}. Other launchpads: the change across the graduation minute in our merged minute series, the last close before it against the first close after it. A claim needs ${d.minGraduates} graduates. The header counts the two parts apart: ${big(m.completed)} pump.fun curves read apart (of ${big(m.graduates)} pump.fun graduates) and ${big(total)} graduates of the other launchpads.`} />
        <span className="mono">{`n=${big(m.completed)} pump.fun curves + ${big(total)} other graduates`}</span>
      </div>
      <p className="page-sub" style={{ margin: 0 }}>What happens to the price in the minute a token graduates, and is the new pool at the same price?</p>
      {graduates && <p className="lp-grad-share">{graduates}</p>}
      <Measured m={m} />
      <p className="section-note" style={{ margin: 0 }}>{measuredShort(m)}<Info text={`${lead}${empty.length ? ` On ${empty.map((x) => launchpadName(x.launchpad)).join(" and ")} the new pool is nearly empty (median ${empty.map((x) => fmtLiquidity(x.liquidity!.median!)).join(" and ")}), so a price there rests on a few dollars.` : ""}`} /></p>
      <div className="lp-second">
        <div className="tbl-scroll">
          <h3 className="lp-second-sub">Same question, other launchpads</h3>
          <table className="table" style={{ fontSize: 12.5 }}>
          <thead><tr><th>Other launchpads</th><th>Graduates</th><th><span className="lp-th">Median change<Info text="Across the graduation minute: the last close before it against the first close after it." /></span></th><th>Doubled</th><th>New pool liquidity</th></tr></thead>
          <tbody>
            {others.map((x) => (
              <tr key={x.launchpad} style={{ cursor: "default" }}>
                <td><LaunchpadLabel id={x.launchpad} /></td>
                <td>{big(x.n)}</td>
                <td>{ok(x) && x.medianChangePct !== null ? signed(x.medianChangePct) : <span style={{ color: "var(--dim)" }}>too few yet</span>}</td>
                <td>{ok(x) ? `${big(x.doubled)} of ${big(x.n)}` : <span style={{ color: "var(--dim)" }}>–</span>}</td>
                <td>{x.liquidity && x.liquidity.median !== null ? `median ${fmtLiquidity(x.liquidity.median)}` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {d.example && d.example.minutes.length >= 3 && <ExampleChart e={d.example} />}
      </div>
    </section>
  );
}
