import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { ThreadCopy } from "@/components/ThreadCopy";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { solChart } from "@/lib/server/coingecko";
import { defFrom, overview } from "@/lib/server/overview";
import { launchpadName } from "@/lib/launchpads";
import { LOTTERY_RULE } from "@/lib/core/odds";
import { BEST_RULE_TEXT, tooFew } from "@/lib/core/best";

export const metadata: Metadata = { title: "Weekly report" };
export const revalidate = 1800;

/* pct is null (JSON of NaN) for an empty week; shown: at least MIN_ALIVE tokens behind an "alive at" share */
type Share = { k: number; n: number; pct: number | null; low: number | null; high: number | null; shown?: boolean };
type Week = {
  /* hours and whole days of the week the daily capture covered (cache.ts coveredHours) */
  capturedHours?: number; capturedDays?: number;
  from: string; to: string; sampled: number; daily: number; everAlive: Share; alive1h: Share; medianLifeHours: number | null; deaths: number;
  bestLaunchpad: (Share & { launchpad: string; pct: number }) | null; bestWhy?: string; lottery: { measured: number; reached: Array<{ multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null }> };
};
type Etf = { tickers: string[]; days: Array<{ date: string; total: { flow: { value: number | null; reason?: string } } }> };

const d = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);
const usd = (v: number) => `${v < 0 ? "−" : "+"}$${(Math.abs(v) / 1e6).toFixed(1)}M`;
const pctChange = (a: number, b: number) => ((a - b) / b) * 100;
const signed = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
/* one decimal, or "–" for an empty week (never "NaN") */
const f1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(1));
/* "alive at 1 h" needs MIN_ALIVE alive tokens (lib/core/best.ts); older caches have no flag */
const shown1h = (w: Week) => w.sampled > 0 && w.alive1h.pct !== null && (w.alive1h.shown ?? true);
/* Week-over-week only when both weeks have enough daily capture (numbers use daily captures only since 4 December 2026). */
const comparable = (a: Week, b: Week) => a.sampled >= 100 && b.sampled >= 100 && a.everAlive.pct !== null && b.everAlive.pct !== null && shown1h(a) && shown1h(b);

export default async function WeeklyPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [w, o, month, etf] = await Promise.all([cached<{ current: Week; previous: Week }>(`weekly:${def}`), overview(def), solChart("1M"), cached<Etf>("etf")]);
  if (!w) return <div className="content"><h1 className="page-title">Weekly report</h1><p className="section-note">No computed data yet.</p></div>;
  const c = w.current, p = w.previous;
  const wow = comparable(c, p);
  /* Every number ends on the same closed UTC day: the sample week is [from, to), and the market is read at "to"
   * (00:00 UTC after the last day), never live. */
  const end = Date.parse(c.to), weekAgo = end - 7 * 86_400_000;
  const range = `${d(c.from)}–${d(new Date(end - 86_400_000).toISOString())}`;
  const prices = month?.prices ?? [], caps = month?.caps ?? [];
  const at = (list: number[][], t: number) => [...list].reverse().find((x) => x[0] <= t)?.[1] ?? null;
  const solNow = at(prices, end), solThen = at(prices, weekAgo);
  const capNow = at(caps, end), capThen = at(caps, weekAgo);
  /* Memecoins: the daily records (measured or reconstructed) of the last closed day and of a week before it */
  const before = (t: number) => [...o.memeSeries].reverse().find((x) => x.t < t) ?? null;
  const memeNowPoint = before(end), memeThenPoint = before(weekAgo);
  /* Like with like: a reconstructed week-ago value (today's top 50 only) is compared with a reconstructed value of the
   * end day when there is one; dominance change only when both ends are measured. */
  const reconAtEnd = [...o.memeSeries].reverse().find((x) => x.reconstructed && x.t < end) ?? null;
  const memeNow = memeThenPoint?.reconstructed && !memeNowPoint?.reconstructed ? (reconAtEnd && reconAtEnd.t >= weekAgo ? reconAtEnd.v : null) : memeNowPoint?.v ?? null;
  const domNow = memeNowPoint && !memeNowPoint.reconstructed && capNow ? (memeNowPoint.v / capNow) * 100 : null;
  const domThen = memeThenPoint && !memeThenPoint.reconstructed && capThen ? (memeThenPoint.v / capThen) * 100 : null;
  const etfWeek = (etf?.days ?? []).filter((x) => x.date >= c.from.slice(0, 10) && x.date < c.to.slice(0, 10));
  const etfPublished = etfWeek.filter((x) => x.total.flow.value !== null);
  const etfSum = etfPublished.reduce((s, x) => s + x.total.flow.value!, 0);
  /* a day on which every fund reported exactly 0 is a gap; we do not know whether it was published (3 December 2026) */
  const etfZero = etfWeek.filter((x) => x.total.flow.value === null && x.total.flow.reason === "all_zero").length;
  const etfOther = etfWeek.filter((x) => x.total.flow.value === null).length - etfZero;
  const r10 = c.lottery.reached.find((x) => x.multiple === 10);

  /* "1 of 7 days captured": whole days of the week the daily capture covered; under 7 the week is partial */
  const days = c.capturedDays !== undefined ? ` · ${c.capturedDays} of 7 days captured` : "";
  const partial = c.capturedDays !== undefined && c.capturedDays < 7;
  const lines = {
    pulse: c.sampled ? `${f1(c.everAlive.pct)}% of new Solana tokens ever had a real market (${def} definition, ${c.sampled.toLocaleString("en-US")} sampled, weighted by launches, PumpSwap not counted)${shown1h(c) ? `; ${f1(c.alive1h.pct)}% were still alive 1 h after launch` : ""}.${wow ? ` A week earlier: ${f1(p.everAlive.pct)}% and ${f1(p.alive1h.pct)}%.` : ""}` : null,
    death: c.medianLifeHours !== null ? `Kill zone: half of the new tokens that ever had a real market were dead within ${hrs(c.medianLifeHours)} (median lifetime, ${c.deaths} deaths observed).` : null,
    /* named only under the best-launchpad rule (lib/core/best.ts) */
    best: c.bestLaunchpad ? `Best launchpad: ${launchpadName(c.bestLaunchpad.launchpad)}, ${c.bestLaunchpad.pct.toFixed(1)}% ever alive (${c.bestLaunchpad.k} of ${c.bestLaunchpad.n}).` : c.sampled ? (c.bestWhy === "fewLaunchpads" ? `Best launchpad: too few launchpads with enough tokens to compare yet (at least two must pass: ${BEST_RULE_TEXT}).` : `Best launchpad: too few tokens this week to name one (${BEST_RULE_TEXT}).`) : null,
    /* "1 in N" only from LOTTERY_RULE.minHitsForPoint tokens up; fewer: the count and "at best about" (Odds page rule) */
    odds: r10 && c.lottery.measured ? (r10.k >= LOTTERY_RULE.minHitsForPoint ? `Odds: 1 in ${Math.round(r10.oneIn!).toLocaleString("en-US")} new tokens still trading 5–15 min after launch reached 10× (${r10.k} of ${c.lottery.measured} measured, weighted by launches, peaks before graduation, PumpSwap not counted).` : r10.k ? `Odds: ${r10.k} token${r10.k > 1 ? "s" : ""} of ${c.lottery.measured} measured new tokens reached 10× after minutes 5–15: at best about 1 in ${Math.round(r10.oneInLow!).toLocaleString("en-US")} (weighted by launches, peaks before graduation, PumpSwap not counted).` : `Odds: none of ${c.lottery.measured} new tokens still trading 5–15 min after launch reached 10× (at best 1 in ${Math.round(r10.oneInLow!).toLocaleString("en-US")}, weighted by launches, peaks before graduation, PumpSwap not counted).`) : null,
    market: solNow && solThen ? `SOL ${signed(pctChange(solNow, solThen))} on the week to $${solNow.toFixed(2)} at the close of ${d(new Date(end - 86_400_000).toISOString())}${memeNow && memeThenPoint ? `; Solana memecoins ${signed(pctChange(memeNow, memeThenPoint.v))}${memeThenPoint.reconstructed ? " (top 50, reconstructed)" : ""}` : ""}${domNow !== null ? (domThen !== null ? `; meme dominance ${domThen.toFixed(1)}% → ${domNow.toFixed(1)}% of SOL` : `; meme dominance ${domNow.toFixed(1)}% of SOL`) : ""}.` : null,
    etf: etfWeek.length ? `Spot SOL ETFs: ${etfPublished.length ? `${usd(etfSum)} net over ${etfPublished.length} days with flows` : "no day with flows"}${etfZero ? `; on ${etfZero} day${etfZero > 1 ? "s" : ""} all ${etf?.tickers.length ?? ""} funds reported 0 (shown as a gap)` : ""}${etfOther ? `; ${etfOther} not published` : ""} (SoSoValue).` : null,
  };
  const posts = [
    `Solana Pulse weekly, ${range}${days}: how many new Solana tokens survive, from a daily random sample of every launchpad.`,
    lines.pulse, lines.death, lines.best, lines.odds, lines.market, lines.etf,
    `Data by @coingecko API and SoSoValue. Method and live curves on Solana Pulse.`,
  ].filter((x): x is string => !!x);

  return (
    <div className="content dz">
      <header className="page-head">
        <div><h1 className="page-title">Weekly report</h1><p className="page-sub">Tokens launched {range} (UTC){days}.{partial && <> <span className="badge badge-warn">Partial week</span><Info text={`The daily capture covered ${c.capturedDays} of these 7 days (${Math.round(c.capturedHours ?? 0)} h); every number describes only the captured hours.`} /></>}</p></div>
        <DefinitionBadge value={def} />
      </header>
      <section className="panel">
        <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          <div className="kpi"><span className="kicker">Sampled launches</span><span className="kpi-value">{c.sampled.toLocaleString("en-US")}</span><span className="kpi-sub">{(c.daily * 100).toFixed(0)}% from the daily capture · no PumpSwap</span></div>
          <div className="kpi"><span className="kicker">Ever alive</span><span className="kpi-value">{c.everAlive.pct !== null ? `${f1(c.everAlive.pct)}%` : "–"}</span><span className="kpi-sub">{!c.sampled ? "no daily capture this week" : wow ? `${signed(c.everAlive.pct! - p.everAlive.pct!)} pts w/w` : `95% CI ${f1(c.everAlive.low)}–${f1(c.everAlive.high)}%`}</span></div>
          <div className="kpi"><span className="kicker">Alive at 1 h</span><span className="kpi-value">{shown1h(c) ? `${f1(c.alive1h.pct)}%` : "–"}</span><span className="kpi-sub">{!shown1h(c) ? tooFew(c.alive1h.k) : wow ? `${signed(c.alive1h.pct! - p.alive1h.pct!)} pts w/w` : `n=${c.alive1h.n.toLocaleString("en-US")}`}</span></div>
          <div className="kpi"><span className="kicker">Median lifetime</span><span className="kpi-value">{c.medianLifeHours !== null ? hrs(c.medianLifeHours) : "–"}</span><span className="kpi-sub">{c.medianLifeHours !== null ? `ever-alive tokens, ${c.deaths} deaths` : "not reached with 5 tokens still alive yet"}</span></div>
          <div className="kpi"><span className="kicker">SOL · week</span><span className={`kpi-value ${solNow && solThen && solNow >= solThen ? "up" : "down"}`}>{solNow && solThen ? signed(pctChange(solNow, solThen)) : "–"}</span><span className="kpi-sub">{solNow ? `$${solNow.toFixed(2)} at the week's end` : ""}</span></div>
          <div className="kpi"><span className="kicker">SOL ETF · week</span><span className={`kpi-value ${etfSum >= 0 ? "up" : "down"}`}>{etfPublished.length ? usd(etfSum) : "–"}</span><span className="kpi-sub">{etfPublished.length} of {etfWeek.length} days with flows{etfZero ? `, ${etfZero} all 0` : ""}</span></div>
        </div>
      </section>
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">X thread</h2><span className="src">{posts.length} posts · every number from the data above</span></div>
        <ThreadCopy posts={posts} />
      </section>
      <Faq title="About Weekly report" items={[
        { q: "Which week is this?", a: <p>{`The last 7 closed UTC days before the day the newest capture window ends: tokens launched ${range}. The report is composed again every day, and the market is read at the end of that week, never live.`}</p> },
        { q: "What does “Partial week” mean?", a: <p>{`The daily capture samples the 24 hours before each run. This week it covered ${c.capturedDays ?? "–"} of the 7 days (${Math.round(c.capturedHours ?? 0)} h), so every survival number describes only those hours. A week is whole once the capture ran on all 7 days.`}</p> },
        { q: "Why is there no week-over-week change?", a: <p>Every number comes from the daily capture, which started on 1 Dec 2026, so the previous week has no sample of its own yet. Changes appear once two whole weeks of daily capture exist.</p> },
        { q: "How is the best launchpad of the week chosen?", a: <p>{`The highest share of tokens ever alive among launchpads with at least 5 such tokens, named only under the best-launchpad rule (${BEST_RULE_TEXT}) and only when at least two launchpads pass it.`}</p> },
        { q: "Can I post the thread?", a: <p>Yes: every post is built from the numbers on this page, with the data sources named. Copy a post or the whole thread.</p> },
        { q: "Where does the data come from?", a: <p>New launches come from our daily random sample (CoinGecko on-chain, weighted by launches, PumpSwap left out); market data from the CoinGecko API at the week&apos;s end; SOL ETF flows from SoSoValue.</p> },
      ]} />
      <footer className="src">Daily random sample of new launches ({def}, weighted by launches) · market by CoinGecko API at the week&apos;s end · SOL ETF by SoSoValue.</footer>
    </div>
  );
}
