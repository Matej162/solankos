import type { Metadata } from "next";
import { AreaChart } from "@/components/AreaChart";
import { FlowBars, LaunchBars } from "@/components/EtfParts";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";

export const metadata: Metadata = { title: "SOL ETF" };
export const revalidate = 600;

type Cell = { value: number | null; reason?: string };
type Etf = { tickers: string[]; days: Array<{ date: string; total: { flow: Cell; assets: Cell }; funds: Record<string, { flow: Cell; assets: Cell }> }> };
type Launches = { windows: Array<{ window: string; launches: number; sampled: number }> };

const usd = (v: number, sign = false) => `${sign ? (v < 0 ? "−" : "+") : v < 0 ? "−" : ""}$${Math.abs(v) >= 1e9 ? `${(Math.abs(v) / 1e9).toFixed(2)}B` : `${(Math.abs(v) / 1e6).toFixed(1)}M`}`;
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const MIN_CORR_DAYS = 20;

function pearson(a: number[], b: number[]) {
  const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * db);
}

export default async function EtfPage() {
  const [etf, launches] = await Promise.all([cached<Etf>("etf"), cached<Launches>("launches")]);
  if (!etf) return <div className="content"><h1 className="page-title">SOL ETF</h1><p className="section-note">No ETF data yet.</p></div>;
  const published = etf.days.filter((d) => d.total.flow.value !== null);
  const last = published.at(-1);
  const sum = published.reduce((s, d) => s + d.total.flow.value!, 0);
  /* Gaps: days on which every fund reported exactly 0 (we cannot tell a real zero from an unpublished day) and days
   * not published (copied or missing). Both are gaps, never zeros; only the wording differs (3 December 2026). */
  const zeroDays = etf.days.filter((d) => d.total.flow.value === null && d.total.flow.reason === "all_zero").length;
  const otherGaps = etf.days.length - published.length - zeroDays;
  const gapText = [zeroDays ? `on ${zeroDays} day${zeroDays > 1 ? "s" : ""} all ${etf.tickers.length} funds reported 0 (shown as a gap)` : "", otherGaps ? `${otherGaps} day${otherGaps > 1 ? "s were" : " was"} not published` : ""].filter(Boolean).join("; ");
  const outflowDays = published.filter((d) => d.total.flow.value! < 0).length;
  const assetsLast = [...etf.days].reverse().find((d) => d.total.assets.value !== null);
  const assets = etf.days.filter((d) => d.total.assets.value !== null).map((d) => ({ t: Date.parse(d.date), v: d.total.assets.value! }));
  /* Launches per UTC day: the daily capture where present, else the backfill (which undercounts older days) */
  const byDay = new Map<string, { launches: number; kind: string }>();
  for (const w of launches?.windows ?? []) {
    const [kind, date] = w.window.split("|");
    if (!byDay.has(date) || kind === "daily") byDay.set(date, { launches: w.launches, kind });
  }
  const launchDays = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, v]) => ({ date, ...v }));
  const overlap = published.filter((d) => byDay.get(d.date)?.kind === "daily");
  const r = overlap.length >= MIN_CORR_DAYS ? pearson(overlap.map((d) => d.total.flow.value!), overlap.map((d) => byDay.get(d.date)!.launches)) : null;
  const lastFunds = last ? etf.tickers.map((t) => ({ t, flow: last.funds[t]?.flow.value ?? null, assets: [...etf.days].reverse().find((d) => d.funds[t]?.assets.value !== null)?.funds[t]?.assets.value ?? null })).sort((a, b) => (b.assets ?? 0) - (a.assets ?? 0)) : [];
  const totalAssets = lastFunds.reduce((s, f) => s + (f.assets ?? 0), 0);
  const dailyN = launchDays.filter((d) => d.kind === "daily").length;
  const perDay = dailyN ? Math.round(launchDays.filter((d) => d.kind === "daily").reduce((t, d) => t + d.launches, 0) / dailyN) : null;

  return (
    <div className="content dz">
      <header className="page-head"><div><h1 className="page-title">Wall St vs Degens</h1><p className="page-sub">Spot SOL ETF money next to memecoin launch activity, on the same daily timeline.</p></div></header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">SOL ETF overview</h2><span className="src">{published.length} trading days with flows · {etf.tickers.length} US spot SOL ETFs</span></div>
        <div className="panel">
          <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
            <div className="kpi"><span className="kicker">Net flow · last day</span><span className={`kpi-value ${last && last.total.flow.value! >= 0 ? "up" : "down"}`}>{last ? usd(last.total.flow.value!, true) : "–"}</span><span className="kpi-sub">{last ? day(last.date) : ""}</span></div>
            <div className="kpi"><span className="kicker">Net flow · period</span><span className={`kpi-value ${sum >= 0 ? "up" : "down"}`}>{usd(sum, true)}</span><span className="kpi-sub">{published.length} days with flows{zeroDays ? `, ${zeroDays} all funds 0` : ""}{otherGaps ? `, ${otherGaps} not published` : ""}</span></div>
            <div className="kpi"><span className="kicker">Net assets</span><span className="kpi-value">{assetsLast ? usd(assetsLast.total.assets.value!) : "–"}</span><span className="kpi-sub">{assetsLast ? day(assetsLast.date) : ""}</span></div>
            <div className="kpi"><span className="kicker">Outflow days</span><span className="kpi-value">{outflowDays}</span><span className="kpi-sub">of {published.length} days with flows</span></div>
            <div className="kpi"><span className="kicker">Flows vs launches<Info text={`Daily correlation of ETF net flow with memecoin launches indexed, on days that have both; shown from ${MIN_CORR_DAYS} days on.`} /></span><span className="kpi-value">{r !== null ? `r = ${r.toFixed(2)}` : "–"}</span><span className="kpi-sub">{r !== null ? `${overlap.length} days` : `needs ${MIN_CORR_DAYS} common days, has ${overlap.length}`}</span></div>
          </div>
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(440px, 1fr))", gap: 22 }}>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Daily net flows</h2><Info text="Green: net inflow, red: net outflow, all funds together. Hatched: every fund reported 0 or the day was not published; never drawn as zero." /></div>
          <p className="section-note" style={{ margin: 0 }}>{`Spot SOL ETFs took ${usd(sum, true)} net over ${published.length} trading days with flows, with outflows on ${outflowDays}.`}</p>
          <FlowBars days={etf.days.map((d) => ({ date: d.date, value: d.total.flow.value, reason: d.total.flow.reason }))} funds={etf.tickers.length} />
          <span className="src">{etf.tickers.length} funds · USD{gapText ? ` · ${gapText}` : ""}</span>
        </section>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Net assets</h2><Info text="Net assets move with the SOL price on days without flows too." /></div>
          <AreaChart points={assets} label="SOL ETF net assets" height={220} />
          <span className="src">all funds · USD · kept daily from 2 Dec 2026</span>
        </section>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(440px, 1fr))", gap: 22 }}>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">By fund</h2><Info text="A 0 is real when another fund reported that day." /></div>
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Fund</th><th>Flow</th><th>Net assets</th><th>Share</th></tr></thead>
            <tbody>{lastFunds.map((f) => (<tr key={f.t} style={{ cursor: "default" }}><td><b>{f.t}</b></td><td style={{ textAlign: "left" }} className={f.flow ? (f.flow > 0 ? "up" : "down") : ""}>{f.flow === null ? "not published" : f.flow === 0 ? "0" : usd(f.flow, true)}</td><td>{f.assets !== null ? usd(f.assets) : "–"}</td><td>{f.assets && totalAssets ? `${((f.assets / totalAssets) * 100).toFixed(1)}%` : "–"}</td></tr>))}</tbody>
          </table>
          <span className="src">{last ? `flow on ${day(last.date)}` : ""}</span>
        </section>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Daily memecoin launches</h2><Info text="Launches indexed by CoinGecko per day (pages × 20), launchpads only; a bar is the 24 h before that day's capture." /></div>
          <p className="section-note" style={{ margin: 0 }}>{`Launches never take a weekend off: about ${perDay !== null ? perDay.toLocaleString("en-US") : "–"} a day indexed.`}</p>
          <LaunchBars days={launchDays} />
          <span className="src">mean of {dailyN} daily captures</span>
        </section>
      </div>
      <Faq title="About SOL ETF" items={[
        { q: "What is a gap in the flow chart?", a: <p>{`A day on which every fund reported exactly 0 (we cannot tell a real zero from an unpublished day) or a day that was not published. Both are drawn as gaps, never as zero${gapText ? `: ${gapText}` : ""}.`}</p> },
        { q: "Why are cumulative inflows not shown?", a: <p>SoSoValue&apos;s per-fund sums disagree with its own total, so we show daily flows and net assets only.</p> },
        { q: "How many days of ETF data are there?", a: <p>{`SoSoValue's free plan returns the last 30 days; we keep every day from 2 Dec 2026. ${published.length} trading days have flows so far.`}</p> },
        { q: "How are daily launches counted?", a: <p>{`From CoinGecko's index of new pools: pages × 20 for each launchpad in the 24 h before our daily capture (about 18:00 UTC), PumpSwap left out. About ${perDay !== null ? perDay.toLocaleString("en-US") : "–"} a day on average over ${dailyN} captures; the same numbers are on Overview and in the League table.`}</p> },
        { q: "Do ETF flows move with memecoin launches?", a: <p>{r !== null ? `Over ${overlap.length} days with both, the daily correlation is r = ${r.toFixed(2)}.` : `Not measured yet: a correlation needs ${MIN_CORR_DAYS} days with both, and there are ${overlap.length}.`}</p> },
        { q: "Where does the data come from?", a: <p>Daily net flows and assets of the US spot SOL ETFs come from SoSoValue and are kept every day. Daily launches come from CoinGecko&apos;s on-chain pool index; PumpSwap is left out, as it holds graduated pump.fun tokens, not launches.</p> },
      ]} />
      <footer className="src">ETF data by SoSoValue · launches by CoinGecko API.</footer>
    </div>
  );
}
