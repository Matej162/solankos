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

/* a published 0 (no flows that day) is "$0", without a sign (8 December 2026) */
const usd = (v: number, sign = false) => v === 0 ? "$0" : `${sign ? (v < 0 ? "−" : "+") : v < 0 ? "−" : ""}$${Math.abs(v) >= 1e9 ? `${(Math.abs(v) / 1e9).toFixed(2)}B` : `${(Math.abs(v) / 1e6).toFixed(1)}M`}`;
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
  /* Gaps: only days not published (missing, or a copy of the day before). A day every fund reported 0 is published with
   * $0.00 on SoSoValue ("Update completed") and counts as a day without flows (8 December 2026). */
  const gaps = etf.days.length - published.length;
  const zeroDays = published.filter((d) => d.total.flow.value === 0).length;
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
  const hist = assetsLast ? [["Today", assetsLast] as const, ...([["Previous published day", 1], ["7 days ago", 7], ["30 days ago", 30]] as const).flatMap(([label, back]) => { const d = atOrBefore(back); return d ? [[label, d] as const] : []; })] : [];

  /* the funds: latest net assets (a copied day is not used), share of the total, the stored trading fields */
  const lastAssets = (t: string) => [...etf.days].reverse().find((d) => d.funds[t]?.assets.value !== null)?.funds[t]?.assets.value ?? null;
  const totalAssets = etf.tickers.reduce((s, t) => s + (lastAssets(t) ?? 0), 0);
  /* the last FLOW_DAYS published days (not calendar days; a 0 included), for "Inflows / Outflows" */
  const recent = published.slice(-FLOW_DAYS);
  const rows: FundRow[] = etf.tickers.map((t) => {
    const a = lastAssets(t), info = etf.funds?.[t];
    return {
      ticker: t, name: info?.name ?? t, exchange: info?.exchange ?? "", assets: a, share: a !== null && totalAssets ? (a / totalAssets) * 100 : null,
      valueTraded: info?.valueTraded ?? null, volume: info?.volume ?? null, premDsc: info?.premDsc ?? null,
      flows: recent.map((d) => ({ date: d.date, value: d.funds[t]?.flow.value ?? null, reason: d.funds[t]?.flow.reason })),
      /* the same day as the KPI "Net flow · last day": the last published day */
      lastFlow: last ? { date: last.date, value: last.funds[t]?.flow.value ?? null, reason: last.funds[t]?.flow.reason } : null,
    };
  }).sort((a, b) => (b.assets ?? 0) - (a.assets ?? 0));
  const attribution = <>ETF data by <a href={SOSO} target="_blank" rel="noreferrer">SoSoValue</a></>;

  return (
    <div className="content dz">
      <header className="page-head"><div><h1 className="page-title">SOL ETF</h1><p className="page-sub">Daily flows and assets of the US spot SOL ETFs, with the SOL price.</p></div><span className="src">{attribution}</span></header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">SOL ETF overview</h2></div>
        <div className="panel">
          <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))" }}>
            <div className="kpi"><span className="kicker">Net flow · last day</span><span className={`kpi-value ${last && last.total.flow.value! > 0 ? "up" : last && last.total.flow.value! < 0 ? "down" : ""}`}>{last ? usd(last.total.flow.value!, true) : "–"}</span><span className="kpi-sub">{last ? day(last.date) : ""}</span></div>
            <div className="kpi"><span className="kicker">Net flow · period</span><span className={`kpi-value ${sum > 0 ? "up" : sum < 0 ? "down" : ""}`}>{usd(sum, true)}</span><span className="kpi-sub">{`${published.length} published days${zeroDays ? `, ${zeroDays} without flows` : ""}${gaps ? `, ${gaps} not published` : ""}`}</span></div>
            <div className="kpi"><span className="kicker">Net assets</span><span className="kpi-value">{assetsLast ? usd(assetsLast.total.assets.value!) : "–"}</span><span className="kpi-sub">{assetsLast ? day(assetsLast.date) : ""}</span></div>
            <div className="kpi"><span className="kicker">Outflow days</span><span className="kpi-value">{outflowDays}</span><span className="kpi-sub">{`of ${published.length} published days`}</span></div>
          </div>
        </div>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <EtfFlowChart days={etf.days.map((d) => ({ date: d.date, value: d.total.flow.value, reason: d.total.flow.reason }))} prices={prices} funds={etf.tickers.length}
          head={<><h2 className="section-title">SOL ETF net flows</h2><Info text={`Bars: net flow of all ${etf.tickers.length} US spot SOL ETFs per trading day, in USD (SoSoValue). Line: SOL price at each day's close (CoinGecko). Data from ${first ? day(first) : "–"}, the first day we stored: SoSoValue's free plan returns the last 30 days, and we keep every day from our first fetch on 2 Dec 2026. SOL ETFs have traded for longer than that. A thin line on zero: every fund reported no flows that day. Hatched: the day was not published (missing, or a copy of the day before); never drawn as zero.`} /></>} />
      </section>

      <div style={{ display: "grid", gridTemplateColumns: hist.length >= 2 ? "repeat(auto-fit, minmax(min(100%, 440px), 1fr))" : "1fr", gap: 22 }}>
        {hist.length >= 2 && (
          <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="section-head"><h2 className="section-title">Historical values</h2><Info text="Net assets of all funds on the latest stored day and on the last stored day at or before 1, 7 and 30 days earlier. A row is shown only when such a day is stored." /><span className="mono">{`since ${first ? day(first) : "–"}`}</span></div>
            <div className="tbl-scroll"><table className="table etf-hist" style={{ fontSize: 13 }}>
              <thead><tr><th>Date</th><th>Net assets</th><th><span className="lp-th">Change since<Info text="From that day to the latest day, net assets of all funds in USD." /></span></th></tr></thead>
              <tbody>{hist.map(([label, d]) => {
                const v = d.total.assets.value!, ch = assetsLast!.total.assets.value! - v;
                return (<tr key={label} style={{ cursor: "default" }}><td><b>{label}</b><span className="etf-sub">{day(d.date)}</span></td><td>{usd(v)}</td><td className={label === "Today" ? "" : ch >= 0 ? "up" : "down"}>{label === "Today" ? "–" : usd(ch, true)}</td></tr>);
              })}</tbody>
            </table></div>
          </section>
        )}
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Net assets</h2><Info text="Net assets move with the SOL price on days without flows too." /></div>
          <AreaChart points={assets} label="SOL ETF net assets" height={220} />
        </section>
      </div>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <EtfFundTable rows={rows} funds={etf.tickers.length} flowDate={last?.date ?? null}
          head={<><h2 className="section-title">Solana ETF funds</h2><Info text={`Every US spot SOL ETF SoSoValue lists. Overview: the flow is the last published day (a 0 included), as in the KPI above; net assets, value traded, volume and premium/discount are SoSoValue's for the fund's latest stored day. A flow of 0 is a real day without flows. Inflows / Outflows: the last ${FLOW_DAYS} published days.`} /></>} />
      </section>

      <Faq title="About SOL ETF" items={[
        { q: "Where does the data come from?", a: <p>Daily net flows, net assets and fund data of the US spot SOL ETFs come from SoSoValue&apos;s API, read once a day and kept. The SOL price comes from the CoinGecko API (its daily close).</p> },
        { q: "Why does the data start where it does?", a: <p>{`SoSoValue's free plan returns only the last 30 days. We keep every day from our first fetch on 2 Dec 2026, so the data starts at ${first ? day(first) : "–"}, 30 days before it, and grows by a day each day. SOL ETFs have traded for longer; earlier days are not in our data.`}</p> },
        { q: "Why are some days hatched, and some at zero?", a: <p>{`A day on which every fund reports 0 is a real day without flows: SoSoValue publishes it as $0.00 ("Update completed"), so it is drawn as a thin line on zero${zeroDays ? ` (${zeroDays} day${zeroDays > 1 ? "s" : ""} here)` : ""}. A day SoSoValue has not published (no row, or no value yet) or a copy of the day before is a hatched gap, never zero${gaps ? ` (${gaps} day${gaps > 1 ? "s" : ""} here)` : ""}.`}</p> },
        { q: "Why are cumulative inflows not shown?", a: <p>SoSoValue&apos;s per-fund sums disagree with its own total, so we show daily flows and net assets only.</p> },
      ]} />
      <footer className="src">{attribution} · SOL price by CoinGecko API.</footer>
    </div>
  );
}
