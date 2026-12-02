import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DefinitionToggle } from "@/components/DefinitionToggle";
import { ThreadCopy } from "@/components/ThreadCopy";
import { cached } from "@/lib/server/db";
import { solChart } from "@/lib/server/coingecko";
import { defFrom, overview } from "@/lib/server/overview";
import { launchpadName } from "@/lib/launchpads";

export const metadata: Metadata = { title: "Weekly report" };
export const revalidate = 1800;

type Share = { k: number; n: number; pct: number; low: number; high: number };
type Week = {
  from: string; to: string; sampled: number; daily: number; everAlive: Share; alive1h: Share; medianDeathHours: number | null; deaths: number;
  bestLaunchpad: (Share & { launchpad: string }) | null; lottery: { measured: number; reached: Array<{ multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null }> };
};
type Etf = { days: Array<{ date: string; total: { flow: { value: number | null } } }> };

const d = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);
const usd = (v: number) => `${v < 0 ? "−" : "+"}$${(Math.abs(v) / 1e6).toFixed(1)}M`;
const pctChange = (a: number, b: number) => ((a - b) / b) * 100;
const signed = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
/* Week-over-week only when both weeks are mostly from the daily capture (the backfill week favours survivors). */
const comparable = (a: Week, b: Week) => a.daily >= 0.8 && b.daily >= 0.8 && b.sampled >= 100;

export default async function WeeklyPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [w, o, month, etf] = await Promise.all([cached<{ current: Week; previous: Week }>(`weekly:${def}`), overview(def), solChart("1M"), cached<Etf>("etf")]);
  if (!w) return <div className="content"><h1 className="page-title">Weekly report</h1><p className="section-note">No computed data yet.</p></div>;
  const c = w.current, p = w.previous;
  const wow = comparable(c, p);
  const range = `${d(c.from)}–${d(c.to)}`;

  /* Market, live: SOL a week ago from the hourly 30-day chart; memecoins from our daily record or the reconstruction */
  const prices = month?.prices ?? [], caps = month?.caps ?? [];
  const at = (list: number[][], t: number) => [...list].reverse().find((x) => x[0] <= t)?.[1] ?? null;
  const weekAgo = Date.parse(c.to) - 7 * 86_400_000;
  const solNow = prices.at(-1)?.[1] ?? null, solThen = at(prices, weekAgo);
  const capNow = caps.at(-1)?.[1] ?? null, capThen = at(caps, weekAgo);
  const memeThenPoint = [...o.memeSeries].reverse().find((x) => x.t <= weekAgo) ?? null;
  /* Like with like: a reconstructed week-ago value (today's top 50 only) is compared with the latest reconstructed
   * value, not with the whole category; dominance change is shown only when both ends are measured. */
  const reconLatest = [...o.memeSeries].reverse().find((x) => x.reconstructed) ?? null;
  const memeNow = memeThenPoint?.reconstructed ? reconLatest?.v ?? null : o.meme?.market_cap ?? null;
  const domNow = o.meme?.market_cap && capNow ? (o.meme.market_cap / capNow) * 100 : null;
  const domThen = memeThenPoint && !memeThenPoint.reconstructed && capThen ? (memeThenPoint.v / capThen) * 100 : null;
  const etfWeek = (etf?.days ?? []).filter((x) => x.date >= c.from.slice(0, 10) && x.date < c.to.slice(0, 10));
  const etfPublished = etfWeek.filter((x) => x.total.flow.value !== null);
  const etfSum = etfPublished.reduce((s, x) => s + x.total.flow.value!, 0);
  const r10 = c.lottery.reached.find((x) => x.multiple === 10);

  const lines = {
    pulse: `${c.everAlive.pct.toFixed(1)}% of ${c.sampled.toLocaleString("en-US")} sampled new Solana tokens ever had a real market (${def} definition); ${c.alive1h.pct.toFixed(1)}% were still alive 1 h after launch.${wow ? ` A week earlier: ${p.everAlive.pct.toFixed(1)}% and ${p.alive1h.pct.toFixed(1)}%.` : ""}`,
    death: c.medianDeathHours !== null ? `Kill zone: tokens that had a market and died lasted a median ${hrs(c.medianDeathHours)} (${c.deaths} deaths observed).` : null,
    best: c.bestLaunchpad ? `Best launchpad: ${launchpadName(c.bestLaunchpad.launchpad)}, ${c.bestLaunchpad.pct.toFixed(1)}% ever alive (n=${c.bestLaunchpad.n}).` : null,
    odds: r10 && c.lottery.measured ? (r10.k ? `Odds: 1 in ${Math.round(r10.oneIn!)} tokens still trading 5–15 min after launch reached 10× (n=${c.lottery.measured}).` : `Odds: none of ${c.lottery.measured} tokens still trading 5–15 min after launch reached 10× (at best 1 in ${Math.round(r10.oneInLow!)}).`) : null,
    market: solNow && solThen ? `SOL ${signed(pctChange(solNow, solThen))} on the week to $${solNow.toFixed(2)}${memeNow && memeThenPoint ? `; Solana memecoins ${signed(pctChange(memeNow, memeThenPoint.v))}${memeThenPoint.reconstructed ? " (top 50, reconstructed)" : ""}` : ""}${domNow !== null ? (domThen !== null ? `; meme dominance ${domThen.toFixed(1)}% → ${domNow.toFixed(1)}% of SOL` : `; meme dominance ${domNow.toFixed(1)}% of SOL`) : ""}.` : null,
    etf: etfWeek.length ? `Spot SOL ETFs: ${etfPublished.length ? `${usd(etfSum)} net over ${etfPublished.length} published days` : "no published flow day"}${etfWeek.length - etfPublished.length ? `, ${etfWeek.length - etfPublished.length} not published` : ""} (SoSoValue).` : null,
  };
  const posts = [
    `Solana Pulse weekly, ${range}: how many new Solana tokens survive, from a daily random sample of every launchpad.`,
    lines.pulse, lines.death, lines.best, lines.odds, lines.market, lines.etf,
    `Data by @coingecko API and SoSoValue. Method and live curves on Solana Pulse.`,
  ].filter((x): x is string => !!x);

  return (
    <div className="content">
      <header className="page-head">
        <div><h1 className="page-title">Weekly report</h1><p className="page-sub">Composed from the data every day; tokens launched {range}.</p></div>
        <DefinitionToggle value={def} />
      </header>
      {!wow && <p className="section-note" style={{ margin: 0 }}>No week-over-week comparison yet: the previous week comes from the one-off rebuild of 23–30 Nov, which favours survivors. Comparisons appear once two full weeks of daily capture exist.</p>}
      <section className="panel">
        <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          <div className="kpi"><span className="kicker">Sampled launches</span><span className="kpi-value">{c.sampled.toLocaleString("en-US")}</span><span className="kpi-sub">{(c.daily * 100).toFixed(0)}% from the daily capture</span></div>
          <div className="kpi"><span className="kicker">Ever alive</span><span className="kpi-value">{c.everAlive.pct.toFixed(1)}%</span><span className="kpi-sub">{wow ? `${signed(c.everAlive.pct - p.everAlive.pct)} pts w/w` : `95% CI ${c.everAlive.low.toFixed(1)}–${c.everAlive.high.toFixed(1)}%`}</span></div>
          <div className="kpi"><span className="kicker">Alive at 1 h</span><span className="kpi-value">{c.alive1h.pct.toFixed(1)}%</span><span className="kpi-sub">{wow ? `${signed(c.alive1h.pct - p.alive1h.pct)} pts w/w` : `n=${c.alive1h.n.toLocaleString("en-US")}`}</span></div>
          <div className="kpi"><span className="kicker">Median death</span><span className="kpi-value">{c.medianDeathHours !== null ? hrs(c.medianDeathHours) : "–"}</span><span className="kpi-sub">{c.deaths} deaths, ever-alive tokens</span></div>
          <div className="kpi"><span className="kicker">SOL · week</span><span className={`kpi-value ${solNow && solThen && solNow >= solThen ? "up" : "down"}`}>{solNow && solThen ? signed(pctChange(solNow, solThen)) : "–"}</span><span className="kpi-sub">{solNow ? `$${solNow.toFixed(2)} now` : ""}</span></div>
          <div className="kpi"><span className="kicker">SOL ETF · week</span><span className={`kpi-value ${etfSum >= 0 ? "up" : "down"}`}>{etfPublished.length ? usd(etfSum) : "–"}</span><span className="kpi-sub">{etfPublished.length} published of {etfWeek.length} days</span></div>
        </div>
      </section>
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">X thread</h2><span className="kicker">{posts.length} posts · every number from the data above</span></div>
        <ThreadCopy posts={posts} />
      </section>
      <footer className="kpi-sub">Sample figures from our daily random sample ({def} definition); market data by CoinGecko API (live); SOL ETF by SoSoValue.</footer>
    </div>
  );
}
