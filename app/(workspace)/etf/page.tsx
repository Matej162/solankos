import type { Metadata } from "next";
import { AreaChart } from "@/components/AreaChart";
import { EtfFlowChart, EtfFundTable, type FundRow } from "@/components/EtfParts";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { solChart } from "@/lib/server/coingecko";
import { cached } from "@/lib/server/db";

export const metadata: Metadata = { title: "SOL ETF" };
export const revalidate = 600;

type Cell = { value: number | null; reason?: string };
type FundInfo = { name: string; exchange: string; date: string | null; valueTraded: number | null; volume: number | null; premDsc: number | null };
type Etf = { tickers: string[]; days: Array<{ date: string; total: { flow: Cell; assets: Cell }; funds: Record<string, { flow: Cell; assets: Cell }> }>; funds?: Record<string, FundInfo> };

const usd = (v: number, sign = false) => `${sign ? (v < 0 ? "−" : "+") : v < 0 ? "−" : ""}$${Math.abs(v) >= 1e9 ? `${(Math.abs(v) / 1e9).toFixed(2)}B` : `${(Math.abs(v) / 1e6).toFixed(1)}M`}`;
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const SOSO = "https://sosovalue.com";
/** Flows of the last trading days per fund in the "Inflows / Outflows" table. */
const FLOW_DAYS = 5;

export default async function EtfPage() {
  const [etf, sol] = await Promise.all([cached<Etf>("etf"), solChart("1Y")]);
  if (!etf) return <div className="content"><h1 className="page-title">SOL ETF</h1><p className="section-note">No ETF data yet.</p></div>;
  const published = etf.days.filter((d) => d.total.flow.value !== null);
  const last = published.at(-1);
  const sum = published.reduce((s, d) => s + d.total.flow.value!, 0);
  /* Gaps: days on which every fund reported exactly 0 (we cannot tell a real zero from an unpublished day) and days
   * not published (copied or missing). Both are gaps, never zeros; only the wording differs (3 December 2026). */
  const zeroDays = etf.days.filter((d) => d.total.flow.value === null && d.total.flow.reason === "all_zero").length;
  const otherGaps = etf.days.length - published.length - zeroDays;
  const gapText = [zeroDays ? `on ${zeroDays} day${zeroDays > 1 ? "s" : ""} all ${etf.tickers.length} funds reported 0` : "", otherGaps ? `${otherGaps} day${otherGaps > 1 ? "s were" : " was"} not published` : ""].filter(Boolean).join("; ");
  const outflowDays = published.filter((d) => d.total.flow.value! < 0).length;
  const assetsDays = etf.days.filter((d) => d.total.assets.value !== null);
  const assetsLast = assetsDays.at(-1);
  const assets = assetsDays.map((d) => ({ t: Date.parse(d.date), v: d.total.assets.value! }));
  const first = etf.days[0]?.date;

  /* SOL price per ETF day: CoinGecko's daily point at 00:00 UTC after that day (its close), from the 1-year chart the
   * Overview already reads (same cached call, no extra one) */
  const closeOf = new Map((sol?.prices ?? []).map(([t, p]) => [new Date(t - 86_400_000).toISOString().slice(0, 10), p]));
  const prices = Object.fromEntries(etf.days.flatMap((d) => (closeOf.has(d.date) ? [[d.date, closeOf.get(d.date)!]] : [])));

  /* Historical values: net assets on the latest day and on the last stored day at or before 1, 7 and 30 days earlier;
   * a row only when such a day is stored */
  const lastT = assetsLast ? Date.parse(assetsLast.date) : 0;
  const atOrBefore = (back: number) => [...assetsDays].reverse().find((d) => Date.parse(d.date) <= lastT - back * 86_400_000) ?? null;
  const hist = assetsLast ? [["Today", assetsLast] as const, ...([["1 day ago", 1], ["7 days ago", 7], ["30 days ago", 30]] as const).flatMap(([label, back]) => { const d = atOrBefore(back); return d ? [[label, d] as const] : []; })] : [];

  /* the funds: latest net assets (a copied day is not used), share of the total, the stored trading fields */
  const lastAssets = (t: string) => [...etf.days].reverse().find((d) => d.funds[t]?.assets.value !== null)?.funds[t]?.assets.value ?? null;
  const totalAssets = etf.tickers.reduce((s, t) => s + (lastAssets(t) ?? 0), 0);
  const recent = etf.days.slice(-FLOW_DAYS);
  const rows: FundRow[] = etf.tickers.map((t) => {
    const a = lastAssets(t), info = etf.funds?.[t];
    return {
      ticker: t, name: info?.name ?? t, exchange: info?.exchange ?? "", assets: a, share: a !== null && totalAssets ? (a / totalAssets) * 100 : null,
      valueTraded: info?.valueTraded ?? null, volume: info?.volume ?? null, premDsc: info?.premDsc ?? null,
      flows: recent.map((d) => ({ date: d.date, value: d.funds[t]?.flow.value ?? null, reason: d.funds[t]?.flow.reason })),
      /* the same day as the KPI "Net flow · last day": the last day with published flows */
      lastFlow: last ? { date: last.date, value: last.funds[t]?.flow.value ?? null, reason: last.funds[t]?.flow.reason } : null,
    };
  }).sort((a, b) => (b.assets ?? 0) - (a.assets ?? 0));
  const attribution = <>ETF data by <a href={SOSO} target="_blank" rel="noreferrer">SoSoValue</a></>;

  return (
    <div className="content dz">
      <header className="page-head"><div><h1 className="page-title">SOL ETF</h1><p className="page-sub">Daily flows and assets of the US spot SOL ETFs, with the SOL price.</p></div><span className="src">{attribution}</span></header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">SOL ETF overview</h2><span className="src">{published.length} trading days with flows · {etf.tickers.length} US spot SOL ETFs</span></div>
        <div className="panel">
          <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
            <div className="kpi"><span className="kicker">Net flow · last day</span><span className={`kpi-value ${last && last.total.flow.value! >= 0 ? "up" : "down"}`}>{last ? usd(last.total.flow.value!, true) : "–"}</span><span className="kpi-sub">{last ? day(last.date) : ""}</span></div>
            <div className="kpi"><span className="kicker">Net flow · period</span><span className={`kpi-value ${sum >= 0 ? "up" : "down"}`}>{usd(sum, true)}</span><span className="kpi-sub">{published.length} days with flows{zeroDays ? `, ${zeroDays} all funds 0` : ""}{otherGaps ? `, ${otherGaps} not published` : ""}</span></div>
            <div className="kpi"><span className="kicker">Net assets</span><span className="kpi-value">{assetsLast ? usd(assetsLast.total.assets.value!) : "–"}</span><span className="kpi-sub">{assetsLast ? day(assetsLast.date) : ""}</span></div>
            <div className="kpi"><span className="kicker">Outflow days</span><span className="kpi-value">{outflowDays}</span><span className="kpi-sub">of {published.length} days with flows</span></div>
          </div>
        </div>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="section-head">
          <h2 className="section-title">SOL ETF net flows</h2>
          <Info text={`Bars: net flow of all US spot SOL ETFs per trading day (SoSoValue). Line: SOL price at each day's close (CoinGecko). Data from ${first ? day(first) : "–"}, the first day we stored: SoSoValue's free plan returns the last 30 days, and we keep every day from our first fetch on 2 Dec 2026. SOL ETFs have traded for longer than that. Hatched: every fund reported 0, or the day was not published; never drawn as zero.`} />
          <span className="mono">{`n=${published.length} days with flows`}</span>
        </div>
        <p className="section-note" style={{ margin: 0 }}>{`Spot SOL ETFs took ${usd(sum, true)} net over ${published.length} trading days with flows, with outflows on ${outflowDays}.`}</p>
        <EtfFlowChart days={etf.days.map((d) => ({ date: d.date, value: d.total.flow.value, reason: d.total.flow.reason }))} prices={prices} funds={etf.tickers.length} />
        <span className="src">{etf.tickers.length} funds · USD{gapText ? ` · ${gapText}` : ""} · flows: {attribution} · SOL price: <a href="https://www.coingecko.com/en/coins/solana" target="_blank" rel="noreferrer">CoinGecko</a></span>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: hist.length >= 2 ? "repeat(auto-fit, minmax(440px, 1fr))" : "1fr", gap: 22 }}>
        {hist.length >= 2 && (
          <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="section-head"><h2 className="section-title">Historical values</h2><Info text="Net assets of all funds on the latest stored day and on the last stored day at or before 1, 7 and 30 days earlier. A row is shown only when such a day is stored." /><span className="mono">{`since ${first ? day(first) : "–"}`}</span></div>
            <div className="etf-hist">
              {hist.map(([label, d]) => {
                const v = d.total.assets.value!, ch = v - assetsLast!.total.assets.value!;
                return (<div key={label}><span>{label} <span className="mono">{day(d.date)}</span></span><span><b>{usd(v)}</b></span><span className={label === "Today" ? "" : ch <= 0 ? "up" : "down"}>{label === "Today" ? <span className="mono">net assets</span> : usd(-ch, true)}</span></div>);
              })}
            </div>
            <span className="src">net assets · USD · change: from that day to today</span>
          </section>
        )}
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Net assets</h2><Info text="Net assets move with the SOL price on days without flows too." /></div>
          <AreaChart points={assets} label="SOL ETF net assets" height={220} />
          <span className="src">all funds · USD · from {first ? day(first) : "–"}</span>
        </section>
      </div>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="section-head"><h2 className="section-title">Funds</h2><Info text="Every US spot SOL ETF SoSoValue lists. Value traded, volume and premium/discount are SoSoValue's for the fund's latest stored day." /><span className="mono">{`n=${etf.tickers.length} funds`}</span></div>
        <EtfFundTable rows={rows} funds={etf.tickers.length} flowDate={last?.date ?? null} />
      </section>

      <Faq title="About SOL ETF" items={[
        { q: "Where does the data come from?", a: <p>Daily net flows, net assets and fund data of the US spot SOL ETFs come from SoSoValue&apos;s API, read once a day and kept. The SOL price comes from the CoinGecko API (its daily close).</p> },
        { q: "Why does the data start where it does?", a: <p>{`SoSoValue's free plan returns only the last 30 days. We keep every day from our first fetch on 2 Dec 2026, so the data starts at ${first ? day(first) : "–"}, 30 days before it, and grows by a day each day. SOL ETFs have traded for longer; earlier days are not in our data.`}</p> },
        { q: "Why are some days hatched?", a: <p>{`On some days every fund reports exactly 0: we cannot tell a real zero from a day that was not published yet. Those days, and days that were not published or are a copy of the day before, are drawn hatched as gaps, never as zero${gapText ? `: ${gapText}` : ""}.`}</p> },
        { q: "Why are cumulative inflows not shown?", a: <p>SoSoValue&apos;s per-fund sums disagree with its own total, so we show daily flows and net assets only.</p> },
      ]} />
      <footer className="src">{attribution} · SOL price by CoinGecko API.</footer>
    </div>
  );
}
