import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ShareOnX } from "@/components/ThreadCopy";
import { Faq } from "@/components/Faq";
import { Info, Tooltip } from "@/components/Tooltip";
import { binShort } from "@/lib/bin-label";
import { CountUp } from "@/components/CountUp";
import { TokenLogo } from "@/components/TokenLogo";
import { LaunchpadLabel } from "@/components/LaunchpadMark";
import { solChart } from "@/lib/server/coingecko";
import { defFrom, overview, siteUrl } from "@/lib/server/overview";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { MIN_ALIVE } from "@/lib/core/best";
import { d, hrs, num, oddsPost, pctChange, share, signed, usd, weekFacts, type Week } from "@/lib/server/weekly";
import { defLabel } from "@/lib/core/survival-rules";

export const metadata: Metadata = {
  title: "Weekly report",
  /* the shared link's card (8 December 2026): the week's title and three numbers, drawn by app/api/og/weekly */
  openGraph: { title: "Solana Pulse weekly report", images: [{ url: "/api/og/weekly", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", images: ["/api/og/weekly"] },
};
export const revalidate = 1800;

/* one decimal, or "–" for an empty week (never "NaN") */
const f1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(1));
/* "alive at 1 h" needs MIN_ALIVE alive tokens (lib/core/best.ts); older caches have no flag */
const shown1h = (w: Week) => w.sampled > 0 && w.alive1h.pct !== null && (w.alive1h.shown ?? true);
/* Week-over-week only when both weeks have enough daily capture (numbers use daily captures only since 4 December 2026). */
const comparable = (a: Week, b: Week) => a.sampled >= 100 && b.sampled >= 100 && a.everAlive.pct !== null && b.everAlive.pct !== null && shown1h(a) && shown1h(b);
/* kill-zone bin lower edges in hours (scripts/pulse/workspace.ts BINS): bars up to the median are red */
const BIN_FROM = [0, 5 / 60, 0.25, 1, 3, 6, 12, 24, 72, 168];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DEF_TEXT = { strict: "alive: in 24 h ≥ $5,000 volume and ≥ 25 traded minutes", default: "alive: in 24 h ≥ $500 volume and ≥ 10 traded minutes" } as const;

export default async function WeeklyPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [facts, o, month] = await Promise.all([weekFacts(def), overview(def), solChart("1M")]);
  if (!facts) return <div className="content"><h1 className="page-title">Weekly report</h1><p className="section-note">No computed data yet.</p></div>;
  const { w, c, end, title, days, covered, launchTotal, etfWeek, etfPublished, etfSum, never } = facts;
  const p = w.previous;
  const wow = comparable(c, p);
  /* Every number ends on the same closed UTC day: the sample week is [from, to), and the market is read at "to"
   * (00:00 UTC after the last day), never live. */
  const weekAgo = end - 7 * 86_400_000;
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
  /* a published 0 (every fund reported no flows) is a day without flows; only an unpublished day is a gap (8 December 2026) */
  const etfZero = etfPublished.filter((x) => x.total.flow.value === 0).length;
  const etfOther = etfWeek.length - etfPublished.length;
  const etfOut = etfPublished.filter((x) => x.total.flow.value! < 0).length;
  /* net assets at the week's end: the last day of the week with published net assets */
  const assetsDay = [...etfWeek].reverse().find((x) => x.total.assets?.value != null) ?? null;
  const money = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : `$${(v / 1e6).toFixed(1)}M`);
  const r2 = c.lottery.reached.find((x) => x.multiple === 2), r10 = c.lottery.reached.find((x) => x.multiple === 10);

  /* "6 of 7 days captured": the days the "Launches per day" chart fills (a capture window dated by its middle); under 7 the week is partial */
  const capturedText = c.capturedDays !== undefined ? `${c.capturedDays} of 7 days captured` : null;
  const partial = c.capturedDays !== undefined && c.capturedDays < 7;
  const kz = c.killZone, life = c.lifespans;
  const median = c.medianLifeHours;

  const xPost = [
    `Solana memecoins, ${range}:`,
    never !== null ? `${share(never)} of new tokens never got a real market (n=${num(c.sampled)}, ${defLabel(def)}).` : null,
    median !== null ? `Median lifetime: ${hrs(median)}.` : null,
    etfPublished.length ? `SOL ETFs: ${usd(etfSum)}.` : null,
    `Data by CoinGecko API, via Solana Pulse ${siteUrl()}/weekly`,
  ].filter(Boolean).join(" ");

  /* the X thread (kept from before; 8 December 2026: no "best launchpad" post, the odds post starts with 2×) */
  const lines = {
    pulse: c.sampled ? `${f1(c.everAlive.pct)}% of new Solana tokens ever had a real market (${defLabel(def)} definition, ${c.sampled.toLocaleString("en-US")} sampled, weighted by launches, PumpSwap not counted)${shown1h(c) ? `; ${f1(c.alive1h.pct)}% were still alive 1 h after launch` : ""}.${wow ? ` A week earlier: ${f1(p.everAlive.pct)}% and ${f1(p.alive1h.pct)}%.` : ""}` : null,
    death: median !== null ? `Kill zone: half of the new tokens that ever had a real market were dead within ${hrs(median)} (median lifetime, ${num(c.deaths)} deaths observed).` : null,
    odds: oddsPost(c.lottery.measured, r2, r10),
    market: solNow && solThen ? `SOL ${signed(pctChange(solNow, solThen))} on the week to $${solNow.toFixed(2)} at the close of ${d(new Date(end - 86_400_000).toISOString())}${memeNow && memeThenPoint ? `; Solana memecoins ${signed(pctChange(memeNow, memeThenPoint.v))}${memeThenPoint.reconstructed ? " (top 50, reconstructed)" : ""}` : ""}${domNow !== null ? (domThen !== null ? `; meme dominance ${domThen.toFixed(1)}% → ${domNow.toFixed(1)}% of SOL` : `; meme dominance ${domNow.toFixed(1)}% of SOL`) : ""}.` : null,
    etf: etfWeek.length ? `Spot SOL ETFs: ${etfPublished.length ? `${usd(etfSum)} net over ${etfPublished.length} published days` : "no published day"}${etfZero ? `; ${etfZero} day${etfZero > 1 ? "s" : ""} without flows` : ""}${etfOther ? `; ${etfOther} not published` : ""} (SoSoValue).` : null,
  };
  const posts = [
    `Solana Pulse weekly, ${range}${capturedText ? ` · ${capturedText}` : ""}: how many new Solana tokens survive, from a daily random sample of every launchpad.`,
    lines.pulse, lines.death, lines.odds, lines.market, lines.etf,
    `Data by @coingecko API and SoSoValue. Method and live curves on Solana Pulse.`,
  ].filter((x): x is string => !!x);

  /* launches per day: weekend purple, weekdays grey; the tallest day sets the scale */
  const maxL = Math.max(1, ...covered.map((x) => x.launches!));
  /* launchpads: launched = indexed launches on the captured days; the survival columns from the cache. "24h survivors →
   * day 7" is shown once at least one launchpad has MIN_ALIVE alive at day 7 (8 December 2026) */
  const rows = (c.survivors ?? []).map((s) => ({ ...s, launched: covered.reduce((t, x) => t + (x.byLaunchpad[s.launchpad] ?? 0), 0) })).sort((a, b) => b.launched - a.launched || b.sampled - a.sampled);
  const day7Shown = rows.some((r) => r.day7?.shown && r.day7.pct !== null);
  /* kill zone: red up to the bin that holds the median */
  const medIdx = median !== null ? BIN_FROM.findLastIndex((x) => x <= median) : -1;
  const bins = kz?.histogram ?? [];
  const maxB = Math.max(1e-9, ...bins.map((b) => b.share));
  /* "within the first day" only when the bins from 24 h on can be seen (enough tokens alive that long) */
  const dayVisible = bins.length > 7 && !bins.slice(7).some((b) => b.tooFew);
  const within = (hours: number) => bins.reduce((s, b, i) => s + (BIN_FROM[i + 1] !== undefined && BIN_FROM[i + 1] <= hours ? b.share : 0), 0) * 100;

  return (
    <div className="content wk">
      <header className="wk-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 680 }}>
          <span className="kicker" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            Weekly report · tokens launched {range} (UTC){capturedText ? ` · ${capturedText}` : ""}
            <Info text={`${partial ? "Partial week: " : ""}captured on ${c.capturedDays ?? "–"} of these 7 days (${Math.round(c.capturedHours ?? 0)} h of capture windows); a day counts when a capture window falls mostly on it, as in the chart. Every survival number describes only the captured hours.`} />
          </span>
          <h1 className="wk-title">Memecoin survival, {title}</h1>
        </div>
      </header>

      <section className="wk-duo">
        <div className="wk-hero">
          <span className="kicker">The week in one number</span>
          <span className="wk-big">{never !== null ? <CountUp text={share(never)} /> : "–"}</span>
          <span style={{ font: "500 16px/1.4 var(--font-geist), sans-serif", color: "var(--text2)" }}>of new tokens never got a real market.</span>
          <span className="mono wk-fine" style={{ display: "flex", alignItems: "center", gap: 6 }}>{c.sampled ? `n=${num(c.sampled)} · ${defLabel(def)}` : "no daily capture this week"}<Info text={`${num(c.sampled)} new tokens sampled this week from the daily capture, weighted by launches, PumpSwap not counted. ${def === "strict" ? "Strict" : "Loose"} definition: ${DEF_TEXT[def]}. Never got a real market: never met that rule.`} /></span>
        </div>
        <div className="wk-days">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}><b className="wk-h3">Launches per day</b><Info text="Launches CoinGecko indexed per UTC day (pages × 20), launchpads only (PumpSwap left out); a capture window is dated by its middle and normalised to 24 h, as on Highlights. A day no capture window covers stays empty." /></span>
            <span className="mono wk-fine" style={{ display: "flex", alignItems: "center", gap: 12 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i style={{ width: 8, height: 8, borderRadius: 2, background: "var(--acc)" }} />weekend</span>{covered.length ? `${num(launchTotal)} on ${covered.length} day${covered.length > 1 ? "s" : ""}` : "no capture"}</span>
          </div>
          <div className="wk-bars">
            {days.map((x) => {
              const dow = new Date(`${x.date}T00:00:00Z`).getUTCDay(), weekend = dow === 0 || dow === 6;
              return (
                /* a tap or hover shows the day's count (on a phone the number above the bar is hidden) */
                <Tooltip key={x.date} className="wk-bar-col" text={x.launches !== null ? `${d(x.date)}: ${num(x.launches)} launches` : `${d(x.date)}: no capture`}>
                  <span className="mono wk-bar-val" style={{ fontSize: 11, color: "var(--text2)" }}>{x.launches !== null ? num(x.launches) : ""}</span>
                  {x.launches !== null
                    ? <div className="wk-bar" style={{ height: `${(x.launches / maxL) * 100}%`, background: weekend ? "var(--acc)" : "var(--wk-grey)" }} title={`${d(x.date)}: ${num(x.launches)} launches`} />
                    : <div className="wk-bar-none" title={`${d(x.date)}: no capture`} />}
                  <span className="mono wk-fine" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}><span>{DOW[dow]}</span><span style={{ color: "var(--text2)" }}>{x.date.slice(8).replace(/^0/, "")}</span></span>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <h2 className="section-title">Launchpads</h2>
          <Info text={`PumpSwap is left out: it is where pump.fun tokens trade after graduation, not a launchpad. Launched: launches indexed on the captured days. Alive 24 h: this week's sampled tokens alive 24 h after launch (weighted Kaplan–Meier), shown with at least ${MIN_ALIVE} alive at 24 h; with fewer, how many are alive. ${day7Shown ? "24h survivors → day 7: of all sampled tokens alive at 24 h and observed for 7 days (this week's are not 7 days old yet), the share alive at day 7, shown only with at least " + MIN_ALIVE + " alive at day 7." : "A column for how many of the tokens alive at 24 h are still alive at day 7 appears once a launchpad has " + MIN_ALIVE + " such tokens."}`} />
        </div>
        <div className="wk-table">
          <div className={`wk-tr wk-th${day7Shown ? "" : " wk-tr3"}`}><span>Launchpad</span><span style={{ textAlign: "right" }}>Launched</span><span style={{ textAlign: "right" }}>Alive 24h</span>{day7Shown && <span>24h survivors → day 7</span>}</div>
          {rows.map((r) => (
            <div key={r.launchpad} className={`wk-tr${day7Shown ? "" : " wk-tr3"}`}>
              <span style={{ fontWeight: 500, minWidth: 0 }}><LaunchpadLabel id={r.launchpad} size={18} /></span>
              <span className="mono" style={{ textAlign: "right" }}>{r.launched ? num(r.launched) : "–"}</span>
              <span className="mono" style={{ textAlign: "right" }} title={r.alive24 ? `${r.alive24.alive} tokens alive at 24 h` : `a share needs at least ${MIN_ALIVE} alive at 24 h`}>{r.alive24 ? share(r.alive24.pct) : <span style={{ color: "var(--dim)" }}>{`${r.alive24SoFar} alive`}</span>}</span>
              {!day7Shown ? null : r.day7?.shown && r.day7.pct !== null
                ? <span style={{ display: "flex", alignItems: "center", gap: 10 }} title={`${num(r.day7.k)} of ${num(r.day7.n)} tokens alive at 24 h were alive at day 7`}><span className="wk-track"><span style={{ width: `${r.day7.pct}%`, background: launchpadColor(r.launchpad) }} /></span><span className="mono" style={{ minWidth: 92, textAlign: "right" }}>{share(r.day7.pct)} <span style={{ color: "var(--dim)" }}>{`(${num(r.day7.k)} of ${num(r.day7.n)})`}</span></span></span>
                : <span className="mono" style={{ color: "var(--dim)" }} title={r.day7 ? `${r.day7.k} alive at day 7 so far` : "no token alive at 24 h observed for 7 days yet"}>too few yet</span>}
            </div>
          ))}
          {!rows.length && <div className="wk-tr"><span className="section-note">No sampled launches this week.</span></div>}
        </div>
      </section>

      <section className="wk-pair">
        <div className="wk-card">
          <span className="kicker" style={{ display: "flex", alignItems: "center", gap: 6 }}>Kill zone{kz && <Info text={`Median lifetime among this week's tokens that ever had a real market (weighted Kaplan–Meier, ${defLabel(def)} definition), and when the observed deaths came. A token needs about ${kz.floorMinutes} traded minutes before it counts as alive, so no death before about ${kz.floorMinutes} min can be seen (hatched: below that floor, or too few tokens that old yet).${dayVisible ? ` ${share(within(24))} of the observed deaths came within the first day.` : ""}`} />}</span>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span className="wk-mid" style={{ color: median !== null ? "var(--down)" : "var(--dim)" }}>{median !== null ? hrs(median) : "–"}</span>
            <span style={{ font: "400 13px/1.35 var(--font-geist), sans-serif", color: "var(--text2)" }}>{median !== null ? "median lifetime of a token that ever had a real market" : `median not reached with ${MIN_ALIVE} tokens still alive yet`}</span>
          </div>
          {bins.length > 0 && (
            <div className="wk-hist-wrap">
            {/* value axis (9 December 2026): bars scale to the largest share, so its top is that share */}
            <div className="wk-hist-axis mono" aria-hidden><span style={{ top: 0 }}>{share(maxB * 100)}</span><span style={{ top: "calc((100% - 15px) / 2)" }}>{share(maxB * 50)}</span><span style={{ top: "calc(100% - 15px)" }}>0%</span></div>
            <div className="wk-hist">
              {bins.map((b, i) => (
                <Tooltip key={b.label} className="wk-hist-col" text={b.belowFloor ? `${b.label}: below the measurement floor (${kz!.floorMinutes} min)` : b.tooFew ? `${b.label}: too few tokens alive this long yet` : `${b.label}: ${num(b.k)} deaths (${share(b.share * 100)} of deaths, weighted)`}>
                  <div style={{ flex: 1, display: "flex", alignItems: "flex-end" }}>
                    {b.belowFloor || b.tooFew
                      ? <div className="wk-hist-none" />
                      : <div style={{ width: "100%", borderRadius: "3px 3px 0 0", minHeight: b.share > 0 ? 2 : 0, height: `${(b.share / maxB) * 100}%`, background: i <= medIdx ? "var(--down)" : "var(--wk-grey)" }} />}
                  </div>
                  <span className="mono kz-lab" data-odd={i % 2 === 1 || undefined} style={{ fontSize: 9, color: "var(--dim)", textAlign: "center", whiteSpace: "nowrap" }}>{binShort(b.label)}</span>
                </Tooltip>
              ))}
            </div>
            </div>
          )}
          <span style={{ font: "400 13px/1.45 var(--font-geist), sans-serif", color: "var(--text2)" }}>
            {kz && kz.deathsObserved ? `${share(within(1))} of observed deaths came within the first hour (n=${num(kz.deathsObserved)})` : "No death observed this week yet."}
          </span>
        </div>
        <div className="wk-card">
          <span className="kicker" style={{ display: "flex", alignItems: "center", gap: 6 }}>Solana ETF funds<Info text="US spot SOL ETFs, SoSoValue. SoSoValue publishes trading days only: weekends have no flow. A published 0 is a day without flows; net assets are the last published day of the week." /></span>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span className={`wk-mid ${etfSum > 0 ? "up" : etfSum < 0 ? "down" : ""}`}>{etfPublished.length ? usd(etfSum) : "–"}</span>
            <span style={{ font: "400 13px/1.35 var(--font-geist), sans-serif", color: "var(--text2)" }}>SOL ETF net flow this week</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {([
              ["Published days", `${etfPublished.length}${etfZero ? ` (${etfZero} without flows)` : ""}${etfOther ? `, ${etfOther} not published` : ""}`],
              ["Outflow days", String(etfOut)],
              [`Net assets${assetsDay ? `, ${d(assetsDay.date)}` : ""}`, assetsDay ? money(assetsDay.total.assets!.value!) : "–"],
            ] as const).map(([k, v]) => (<div key={k} className="wk-kv"><span>{k}</span><b className="mono">{v}</b></div>))}
          </div>
        </div>
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <h2 className="section-title">Lifespans of the week</h2>
          <Info text={`Among this week's ${life?.everAlive ?? 0} sampled tokens that ever had a real market (${defLabel(def)} definition): the longest lifetime (a token still alive: its age at the last read) and the fastest death observed. A token that dies before about ${life?.floorMinutes ?? "–"} traded minutes never counts as alive, so a faster death cannot be seen.`} />
        </div>
        <div className="wk-pair">
          {([["Longest-lived", life?.longest ?? null, "up"], ["Fastest death", life?.fastest ?? null, "down"]] as const).map(([kind, t, tone]) => (
            <div key={kind} className="wk-card" style={{ gap: 10 }}>
              <span className="kicker">{kind}</span>
              {t ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <TokenLogo src={t.image} symbol={t.symbol} size={28} />
                    <span style={{ font: "600 22px/1 var(--font-geist), sans-serif" }}>{`$${t.symbol}`}</span>
                    <span className={tone} style={{ font: "600 15px/1 var(--font-geist), sans-serif" }}>{tone === "up" ? (t.alive ? `${hrs(t.hours)} and still alive` : `lived ${hrs(t.hours)}`) : `dead at ${hrs(t.hours)}`}</span>
                  </div>
                  <span style={{ font: "400 12.5px/1.4 var(--font-geist), sans-serif", color: "var(--muted)" }}>
                    {t.launchpad === "pump-fun" && t.graduated ? "pump.fun (graduated)" : launchpadName(t.launchpad)} · launched {d(t.createdAt)}
                    {tone === "up" ? (t.alive ? " · alive at the last read" : "") : ` · deaths under about ${life!.floorMinutes} min cannot be seen`}
                  </span>
                </>
              ) : <span className="section-note" style={{ margin: 0 }}>{tone === "up" ? "No token this week ever had a real market yet." : "No death observed this week yet."}</span>}
            </div>
          ))}
        </div>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Share on X</h2><span className="src">every number from the data above</span></div>
        <ShareOnX post={xPost} posts={posts} />
      </section>
      <Faq title="About Weekly report" items={[
        { q: "Which week is this?", a: <p>{`The last 7 closed UTC days before the day the newest capture window ends: tokens launched ${range}. The report is composed again every day, and the market is read at the end of that week, never live.`}</p> },
        { q: "What does a partial week mean?", a: <p>{`The daily capture samples the 24 hours before each run. This week it was captured on ${c.capturedDays ?? "–"} of the 7 days (${Math.round(c.capturedHours ?? 0)} h of capture windows), so every survival number describes only those hours. A week is whole once the capture ran on all 7 days.`}</p> },
        { q: "Why is there no week-over-week change?", a: <p>Every number comes from the daily capture, which started on 1 Dec 2026, so the previous week has no sample of its own yet. Changes appear once two whole weeks of daily capture exist.</p> },
        { q: "Why is no launchpad named the best of the week?", a: <p>{`A week is too short for that: a share of tokens ever alive mostly measures how many tokens a launchpad lets trade in the first minutes. The table shows what lasts instead: alive at 24 h, and how many 24 h survivors reach day 7, each only with at least ${MIN_ALIVE} tokens behind it.`}</p> },
        { q: "Can I post the thread?", a: <p>Yes: every post is built from the numbers on this page, with the data sources named. Copy a post or the whole thread.</p> },
        { q: "Where does the data come from?", a: <p>New launches come from our daily random sample (CoinGecko on-chain, weighted by launches, PumpSwap left out); market data from the CoinGecko API at the week&apos;s end; SOL ETF flows from SoSoValue.</p> },
      ]} />
      <footer className="src">Daily random sample of new launches ({defLabel(def)}, weighted by launches) · market by CoinGecko API at the week&apos;s end · SOL ETF by SoSoValue.</footer>
    </div>
  );
}
