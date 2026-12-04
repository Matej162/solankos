import { cookies } from "next/headers";
import Link from "next/link";
import { CheckToken } from "@/components/CheckToken";
import { MiniBars, MiniCurve } from "@/components/MiniCurve";
import { BEST_RULE_TEXT, MIN_ALIVE, observedFor, pickBest, tooFew } from "@/lib/core/best";
import { lotteryText } from "@/lib/core/odds";
import { CURVE_HOURS, countsText, gridLabel, pairShare, shareOf } from "@/lib/core/outlook";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { cached } from "@/lib/server/db";
import { asOf, defFrom, memeMovers, overview } from "@/lib/server/overview";
import { fmtHours, type SurvivalData } from "@/lib/server/survival";

export const revalidate = 300;

type Share = { k: number; n: number; pct: number | null };
type Reach = { multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null; oneInHigh: number | null };
type Odds = { lottery: Array<{ launchpads: string[]; measured: number; reached: Reach[] }> };
type Life = { address: string | null; symbol: string; launchpad: string; hours: number; graduated?: boolean };
type Highlights = { floorMinutes: number; cohortSize: number; sampled: number; stillAlive: number; deathsInCohort: number; longest: Life | null; fastestDeath: Life | null; longestList?: Life[]; fastestList?: Life[] };
type Week = { from: string; to: string; sampled: number; everAlive: Share; alive1h: Share & { shown?: boolean }; medianLifeHours: number | null; bestLaunchpad: { launchpad: string; k: number; n: number; pct: number } | null };
type Etf = { tickers: string[]; days: Array<{ date: string; total: { flow: { value: number | null; reason?: string } } }> };

/* shares: one decimal under 10 %, whole above */
const pct = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`);
const n = (v: number) => Math.round(v).toLocaleString("en-US");
const usd = (v: number | null | undefined) => (v === null || v === undefined ? "–" : Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${v.toFixed(2)}`);
const flow = (v: number) => `${v < 0 ? "−" : "+"}$${Math.abs(v) >= 1e9 ? `${(Math.abs(v) / 1e9).toFixed(2)}B` : `${(Math.abs(v) / 1e6).toFixed(1)}M`}`;
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const change = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? <span style={{ color: "var(--dim)" }}>–</span> : <span className={v >= 0 ? "up" : "down"}>{v >= 0 ? "▲" : "▼"} {Math.abs(v).toFixed(1)}% 24h</span>);
/* a pump.fun launch that graduated is named so; its age still runs from launch here */
const padLabel = (l: Life) => (l.launchpad === "pump-fun" && l.graduated ? "pump.fun (graduated)" : launchpadName(l.launchpad));
/* the horizons a conditional share may compare (each needs MIN_ALIVE tokens alive, i.e. a shown curve point) */
const HORIZONS = [1, 3, 6, 12, 24, 48, 72, 168];

/** One Explore card: the whole card opens its page (stretched link), charts inside stay hoverable. */
function Card({ href, kicker, action, foot, wide, children }: { href: string; kicker: string; action: string; foot: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className="ex-card" data-wide={wide}>
      <div className="ex-head"><span className="kicker">{kicker}</span><Link href={href} className="ex-link">{action} →</Link></div>
      {children}
      <div className="ex-foot mono">{foot}</div>
    </section>
  );
}

export default async function OverviewPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [o, movers, surv, odds, hl, wk, etf] = await Promise.all([
    overview(def), memeMovers(), cached<SurvivalData>(`survival:${def}`), cached<Odds>(`odds:${def}`),
    cached<Highlights>(`highlights:${def}`), cached<{ current: Week }>(`weekly:${def}`), cached<{ tickers: string[]; days: Etf["days"] }>("etf"),
  ]);
  const defName = def === "strict" ? "Strict" : "Default";

  /* ---- hero card: pump.fun alone, plain counts (lib/core/outlook.ts): A → B between horizons with MIN_ALIVE alive;
   * k of n = alive at B of the tokens alive at A that had time to reach B; the axis ends at B ---- */
  const pf = surv?.curves.find((c) => c.launchpad === "pump-fun") ?? null;
  const shownH = HORIZONS.filter((h) => (pf?.plain?.[h]?.[0] ?? 0) >= MIN_ALIVE);
  const B = shownH.at(-1) ?? null;
  const A = B !== null ? (B >= 72 && shownH.includes(24) ? 24 : 1) : null;
  const pair = A !== null && B !== null && B > A ? pairShare(pf?.pairs, A, B) : null;
  const cond = pair && pair.k >= MIN_ALIVE ? { A: A!, B: B!, ...pair } : null;
  /* the curve: of the tokens read at least t hours after creation, the share alive at t (never alive count as dead) */
  const heroPoints = CURVE_HOURS.filter((t) => B !== null && t <= B && (pf?.plain?.[t]?.[0] ?? 0) >= MIN_ALIVE).map((t) => {
    const s = shareOf(pf!.plain![t][0], pf!.plain![t][1]);
    return { x: t, y: s.share, tip: `${t ? `${gridLabel(t)} after launch` : "At launch (ever had a real market)"}: ${pct(s.share * 100)} of sampled pump.fun tokens alive · ${countsText(s)}` };
  });

  /* ---- today's sample: the latest daily capture, three parts ---- */
  const cohort = o.pulse?.cohort ?? null;
  const today = cohort?.today ?? null;

  /* ---- Survival card: median lifetime among ever alive, kill zone up to the observed bins ---- */
  const kz = surv?.killZone.all ?? null;
  const median = kz?.deathQuartilesAmongAlive[1] ?? null;
  const bins = (kz?.histogram ?? []).filter((b) => !b.tooFew);
  const hiddenBins = (kz?.histogram ?? []).length - bins.length;

  /* ---- Odds card: all launches (no PumpSwap), weighted; the "1 in N" rule of lib/core/odds.ts ---- */
  const lot = odds?.lottery[0] ?? null;
  const r10 = lot?.reached.find((r) => r.multiple === 10) ?? null;
  const t10 = r10 ? lotteryText(r10) : null;
  const oddsLead = !r10 || !t10 ? "No measured launches yet." : t10.kind === "point"
    ? `${t10.main} new tokens reached 10× their price in minutes 5–15.`
    : t10.kind === "few" ? `${t10.main} reached 10× their price in minutes 5–15: ${t10.sub}.`
      : `None of ${n(r10.n)} measured new tokens reached 10× their price in minutes 5–15 (${t10.sub}).`;

  /* ---- Launchpads card: alive at 24 h per launchpad, PumpSwap out; best only under the rule ---- */
  const lpRows = (surv?.curves ?? []).filter((c) => c.launchpad !== "pumpswap").map((c) => {
    const p = c.points.find((x) => x.hours === 24) ?? null;
    return { id: c.launchpad, pools: c.pools, p, so: c.aliveSoFar?.[24] ?? 0 };
  }).sort((a, b) => (b.p?.survival ?? -1) - (a.p?.survival ?? -1) || b.pools - a.pools);
  const withPoint = lpRows.filter((r) => r.p);
  const best = pickBest(withPoint, (r) => r.p!.survival, (r) => r.p!.backing);
  const lpMax = Math.max(1e-9, ...withPoint.map((r) => r.p!.survival));
  const lpLead = best
    ? `${launchpadName(best.id)} keeps the most of its sampled tokens alive at 24 h: ${pct(best.p!.survival * 100)} (${best.p!.backing!.alive} alive of ${best.p!.backing!.known} observed).`
    : withPoint.length ? `Too few tokens alive at 24 h to name a best launchpad (${BEST_RULE_TEXT}).` : `No launchpad has ${MIN_ALIVE} sampled tokens alive at 24 h yet, so none is named.`;

  /* ---- lifespans ---- */
  const longest = hl?.longestList ?? (hl?.longest ? [hl.longest] : []);
  const fastest = hl?.fastestList ?? (hl?.fastestDeath ? [hl.fastestDeath] : []);

  /* ---- Highlights: top gainers among the 150 most-traded memecoins (no token age: it would cost a call per coin) ---- */
  const gainers = movers.filter((m) => m.h24 !== null).sort((a, b) => b.h24! - a.h24!).slice(0, 4);

  /* ---- SOL ETF: the last 14 days of the record, gaps hatched ---- */
  const etfDays = (etf?.days ?? []).slice(-14);
  const published = etfDays.filter((d) => d.total.flow.value !== null);
  const inflowDays = published.filter((d) => d.total.flow.value! > 0).length;
  const gaps = etfDays.length - published.length;
  const meme24 = o.meme?.market_cap_change_24h ?? null;
  const etfLead = etfDays.length ? `Spot SOL ETFs took net inflows on ${inflowDays} of the ${published.length} days with flows in the last ${etfDays.length}${gaps ? ` (${gaps} gap${gaps > 1 ? "s" : ""})` : ""}${meme24 !== null ? `; Solana memecoins ${meme24 >= 0 ? "rose" : "fell"} ${Math.abs(meme24).toFixed(1)}% in 24 h` : ""}.` : "No ETF data yet.";

  const w = wk?.current ?? null;
  const etfLast = o.etfLatest;

  return (
    <div className="content">
      <section className="ov-hero">
        <div className="ov-hero-main">
          <span className="ov-eyebrow mono">Solana Pulse · memecoin survival, measured</span>
          <h1 className="ov-title">Every memecoin has a <span className="sol-text">half-life.</span></h1>
          <p className="ov-sub">See how long tokens like it actually lived. Paste a Solana token and we show how tokens from the same launchpad, at the same age, fared after that point: {surv ? `${n(surv.pools)} tokens sampled so far` : "from our daily sample"}.</p>
          <CheckToken large button="Open token report" />
          <div className="ov-steps">
            {[
              ["01", "Paste the address", "Any token from pump.fun, Meteora DBC, Raydium LaunchLab, Bags, LetsBonk or Moonit."],
              ["02", "We find its cohort", "Same launchpad, same age. A graduated pump.fun token is compared with PumpSwap pools, from graduation."],
              ["03", "See what happened", "How many of that cohort were still alive later, with n. A record, not a forecast."],
            ].map(([k, t, d]) => (<div key={k} className="ov-step"><span className="mono" style={{ color: "var(--dim)", fontSize: 11 }}>{k}</span><b>{t}</b><span>{d}</span></div>))}
          </div>
        </div>

        <div className="ov-hero-side">
          <div className="ov-curve-card">
            <div className="ov-curve-head">
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}><b style={{ fontSize: 15 }}>pump.fun survival curve</b><span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>{defName} definition · daily capture · n={pf ? n(pf.pools) : "–"} tokens</span></div>
              <Link href="/survival" className="ex-link">Open survival →</Link>
            </div>
            {cond ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <p style={{ margin: 0, color: "var(--text2)", fontSize: 14, lineHeight: 1.45 }}>Of pump.fun tokens still alive at <b style={{ color: "var(--text)" }}>{gridLabel(cond.A)}</b>, this many were still alive at <b style={{ color: "var(--text)" }}>{gridLabel(cond.B)}</b>:</p>
                <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}><span className="ov-big">{pct(cond.share * 100)}</span><span className="mono" style={{ fontSize: 12, color: "var(--dim)" }}>{countsText(cond)}</span></div>
              </div>
            ) : (
              <p style={{ margin: 0, color: "var(--text2)", fontSize: 14 }}>Of pump.fun tokens alive at 1 h: {tooFew(pf?.aliveSoFar?.[1] ?? 0)}.</p>
            )}
            {heroPoints.length > 1 && B !== null && (
              <MiniCurve points={heroPoints} xMax={B} height={150} label="pump.fun survival curve, share of sampled tokens alive by age"
                xTicks={[{ x: 0, label: "launch" }, ...shownH.filter((h) => h <= B).map((h) => ({ x: h, label: h < 24 ? `${h}h` : `${h / 24}d` }))]}
                highlight={cond ? [cond.A, cond.B] : undefined} dots={cond ? [{ x: cond.A, label: gridLabel(cond.A) }, { x: cond.B, label: gridLabel(cond.B) }] : []} />
            )}
            <div className="ov-curve-foot mono">
              <span>{pf?.observedHours !== undefined ? `${observedFor(pf.observedHours)}; the axis ends at the last horizon with ${MIN_ALIVE}+ tokens alive` : ""}</span>
              <span>alive = real volume and trades over the past 24 h · n: tokens alive at {cond ? gridLabel(cond.A) : "A"} that had time to reach {cond ? gridLabel(cond.B) : "B"}</span>
            </div>
          </div>
        </div>

        <div className="ov-today">
          <span className="live-dot">Today&apos;s sample</span>
          {today && cohort ? (
            <>
              <span className="ov-today-n"><b>{n(cohort.eligible1h)}</b> new tokens <span style={{ color: "var(--dim)" }}>of ~{n(cohort.launchesPerDay)} launches indexed</span></span>
              <div className="ov-stack" role="img" aria-label="Today's sample in three parts">
                {[{ s: today.never, c: "var(--seg)" }, { s: today.died, c: "var(--down)" }, { s: today.alive, c: "var(--up)" }].map((x, i) => (
                  /* weighted widths; the three parts make up the whole sample, so a hidden "still alive" share is the rest */
                  <div key={i} style={{ width: `${Math.max(0.6, i === 2 ? 100 - (today.never.pct ?? 0) - (today.died.pct ?? 0) : x.s.pct ?? 0)}%`, background: x.c }} />
                ))}
              </div>
              <span className="ov-today-legend">
                <span><i style={{ background: "var(--seg)" }} />{pct(today.never.pct)} never had a real market</span>
                <span><i style={{ background: "var(--down)" }} />{pct(today.died.pct)} had one and died</span>
                <span><i style={{ background: "var(--up)" }} />{today.alive.pct !== null ? `${pct(today.alive.pct)} still alive` : `${today.alive.k} still alive (too few for a share)`}</span>
              </span>
              <span className="mono ov-today-note">{defName} · weighted by launches · PumpSwap left out · tokens 1 h+ old at their last read · capture of {cohort.window.split("|")[1]}, the 24 h before it</span>
            </>
          ) : <span className="section-note">No daily sample yet.</span>}
        </div>
      </section>

      <section className="ov-strip" aria-label="Market">
        <Link href="/market#sol" className="ov-strip-cell"><span className="kicker">SOL price →</span><b>{o.sol ? `$${o.sol.usd.toFixed(2)}` : "–"}</b>{change(o.sol?.usd_24h_change)}</Link>
        <Link href="/market#memecoins" className="ov-strip-cell"><span className="kicker">Solana memecoins →</span><b>{usd(o.meme?.market_cap)}</b>{change(o.meme?.market_cap_change_24h)}</Link>
        <Link href="/etf" className="ov-strip-cell"><span className="kicker">SOL ETF net flow →</span><b className={etfLast && etfLast.total.flow.value! >= 0 ? "up" : "down"}>{etfLast ? flow(etfLast.total.flow.value!) : "–"}</b><span className="kpi-sub">{etfLast ? `${day(etfLast.date)} · SoSoValue` : "no published day"}</span></Link>
        <Link href="/market#stablecoins" className="ov-strip-cell"><span className="kicker">Stablecoins on Solana →</span><b>{usd(o.supply)}</b>{o.stableChange !== null ? change(o.stableChange) : <span className="kpi-sub">USDC + USDT on Solana</span>}</Link>
      </section>

      <div className="section-head"><h2 className="section-title" style={{ fontSize: 20 }}>Explore</h2><span className="section-note">Each card is a summary from the same data as its page. Open it for the full analysis.</span></div>

      <div className="ex-grid">
        <Card href="/survival" kicker="Survival" action="Open survival" wide foot={kz ? `time of death · ${defName} · ${kz.deathsObserved} deaths of ${kz.everAlive} ever alive · n=${n(kz.pools)} new launches, weighted · CoinGecko onchain minute OHLCV` : "no data"}>
          <div className="ex-split">
            <div style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="kicker" style={{ color: "var(--down)" }}>Median lifetime</span>
              <span className="ex-num">{median !== null ? fmtHours(median) : "–"}</span>
              <p className="ex-text">{median !== null ? `Half of the new tokens that ever had a real market were dead within ${fmtHours(median)} (Kaplan–Meier: tokens still alive count as alive).` : `Median lifetime not shown: ${tooFew(kz?.everAlive ?? 0)}.`}</p>
            </div>
            <div style={{ flex: "1.4 1 300px", display: "flex", flexDirection: "column", gap: 6 }}>
              <MiniBars label="Time of death of tokens that ever had a real market" height={120}
                bars={bins.map((b) => ({ key: b.label, v: b.share ?? 0, hatch: !!b.belowFloor, color: "var(--down)",
                  tip: b.belowFloor ? `${b.label}: below the measurement floor (about ${kz?.floorMinutes} min), a death this early cannot be seen` : `${b.label}: ${pct((b.share ?? 0) * 100)} of observed deaths (${b.k} tokens)${b.partlyBelowFloor ? `; partly below the measurement floor (about ${kz?.floorMinutes} min)` : ""}` }))} />
              <div className="mono" style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--dim)" }}><span>{bins[0]?.label}</span><span>{bins.at(-1)?.label}</span></div>
              {hiddenBins > 0 && <span className="kpi-sub">Later ages not shown: {kz?.observedHours !== undefined ? observedFor(kz.observedHours) : "too few tokens observed this long yet"}, fewer than {MIN_ALIVE} tokens alive past {bins.at(-1)?.label}.</span>}
            </div>
          </div>
        </Card>

        <Card href="/odds" kicker="Odds" action="Open odds" foot={lot ? `new launches, PumpSwap left out · weighted by launches · n=${n(lot.measured)} measured · base: price in minutes 5–15 · CoinGecko onchain minute OHLCV` : "no data"}>
          <p className="ex-lead">{oddsLead}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: "auto" }}>
            {(lot?.reached ?? []).map((r) => {
              const t = lotteryText(r, true);
              const share = r.n ? (r.k / r.n) * 100 : 0;
              return (
                <div key={r.multiple} className="ex-row">
                  <span className="mono" style={{ fontWeight: 600, fontSize: 13 }}>{r.multiple.toLocaleString("en-US")}×</span>
                  <div className="ex-track">{t.kind === "point" && <div style={{ width: `${Math.max(2, Math.min(100, ((Math.log10(share) + 2) / 4) * 100))}%`, background: "var(--sol-gradient)" }} />}</div>
                  <span style={{ textAlign: "right", fontSize: 12.5, color: t.kind === "point" ? "var(--text)" : "var(--dim)" }}>{t.main}</span>
                </div>
              );
            })}
            <span className="kpi-sub">Bars only for a “1 in N” (5 or more tokens); log scale.</span>
          </div>
        </Card>

        <Card href="/launchpads" kicker="Launchpads" action="Compare" foot={`alive at 24 h · ${defName} · PumpSwap left out (its clock starts at graduation) · weighted by launches`}>
          <p className="ex-lead">{lpLead}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: "auto" }}>
            {lpRows.slice(0, 6).map((r) => (
              <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}><span>{launchpadName(r.id)} <span className="mono" style={{ color: "var(--dim)", fontSize: 10.5 }}>n={r.pools}</span></span><span className="mono" style={{ color: r.p ? "var(--text)" : "var(--dim)" }}>{r.p ? pct(r.p.survival * 100) : `– (${r.so} so far)`}</span></div>
                <div className="ex-track" style={{ height: 6 }}>{r.p && <div style={{ width: `${Math.max(2, (r.p.survival / lpMax) * 100)}%`, background: launchpadColor(r.id) }} />}</div>
              </div>
            ))}
            {lpRows.some((r) => !r.p) && <span className="kpi-sub">“–”: fewer than {MIN_ALIVE} sampled tokens alive at 24 h yet.</span>}
          </div>
        </Card>

        <Card href="/highlights" kicker="Today's lifespans" action="Open highlights" foot={hl ? `longest: every daily capture (${hl.stillAlive} still alive of ${n(hl.sampled)}) · fastest: latest daily sample (${hl.deathsInCohort} deaths of ${n(hl.cohortSize)}) · ${defName}` : "no data"}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="kicker" style={{ color: "var(--up)" }}>Longest alive</span>
            {longest.map((l) => (<div key={l.symbol + l.hours} className="ex-life"><b>${l.symbol}</b><span>{padLabel(l)}</span><span className="mono">{fmtHours(l.hours)}</span></div>))}
            {!longest.length && <span className="kpi-sub">No sampled token is alive.</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="kicker" style={{ color: "var(--down)" }}>Fastest death</span>
            {fastest.map((l) => (<div key={l.symbol + l.hours} className="ex-life"><b>${l.symbol}</b><span>{padLabel(l)}</span><span className="mono">{fmtHours(l.hours)}</span></div>))}
            {!fastest.length && <span className="kpi-sub">No death in the latest daily sample.</span>}
            {hl && <span className="kpi-sub">Measurement floor: a token needs {hl.floorMinutes} traded minutes to count as alive, so no death before about {hl.floorMinutes} min can be seen.</span>}
          </div>
        </Card>

        <Card href="/highlights" kicker="Highlights" action="Open highlights" foot={`top gainers 24 h · the 150 most-traded Solana memecoins · CoinGecko${asOf(movers) ? ` · as of ${asOf(movers)}` : ""}`}>
          <p className="ex-lead">{gainers[0] ? `${gainers[0].name} leads the most-traded Solana memecoins with ${gainers[0].h24! >= 0 ? "+" : ""}${gainers[0].h24!.toFixed(1)}% in 24 h.` : "Market data unavailable right now."}</p>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {gainers.map((m) => (<div key={m.id} className="ex-life"><b>{m.symbol}</b><span>{m.name}</span><span className={`mono ${m.h24! >= 0 ? "up" : "down"}`}>{m.h24! >= 0 ? "+" : ""}{m.h24!.toFixed(1)}%</span></div>))}
          </div>
        </Card>

        <Card href="/etf" kicker="SOL ETF" action="Wall St vs Degens" wide foot={`daily net flow · ${etf?.tickers.length ?? "–"} US spot SOL ETFs · SoSoValue · hatched: all funds reported 0, or not published`}>
          <p className="ex-lead">{etfLead}</p>
          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
            <MiniBars signed height={90} label="Daily net flows of US spot SOL ETFs"
              bars={etfDays.map((d) => ({ key: d.date, v: d.total.flow.value, tip: `${day(d.date)}: ${d.total.flow.value === null ? (d.total.flow.reason === "all_zero" ? `all ${etf?.tickers.length} funds reported 0 (a gap, not a zero)` : "not published") : flow(d.total.flow.value)}` }))} />
            <div className="mono" style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--dim)" }}><span>{etfDays[0] ? day(etfDays[0].date) : ""}</span><span>{etfDays.at(-1) ? day(etfDays.at(-1)!.date) : ""}</span></div>
          </div>
        </Card>

        <Card href="/weekly" kicker="Weekly report" action="Read report" foot="last 7 closed days, updated daily · new launches, PumpSwap left out · weighted by launches">
          <p className="ex-lead">{w ? `${day(w.from)}–${day(new Date(Date.parse(w.to) - 86_400_000).toISOString())}: ${n(w.sampled)} new tokens sampled, ${defName.toLowerCase()} definition.` : "No weekly data yet."}</p>
          {w && (
            <div className="ex-tiles">
              <div><b>{pct(w.everAlive.pct)}</b><span>ever had a real market</span></div>
              <div><b>{w.alive1h.shown !== false && w.alive1h.pct !== null ? pct(w.alive1h.pct) : "–"}</b><span>{w.alive1h.shown !== false && w.alive1h.pct !== null ? "alive at 1 h" : `alive at 1 h: ${tooFew(w.alive1h.k)}`}</span></div>
              <div><b>{w.medianLifeHours !== null ? fmtHours(w.medianLifeHours) : "–"}</b><span>median lifetime, ever alive</span></div>
              <div><b style={{ fontSize: w.bestLaunchpad ? 15 : 18 }}>{w.bestLaunchpad ? launchpadName(w.bestLaunchpad.launchpad) : "–"}</b><span>{w.bestLaunchpad ? `best launchpad, ${pct(w.bestLaunchpad.pct)} ever alive` : "best launchpad: too few tokens to name one"}</span></div>
            </div>
          )}
        </Card>
      </div>

      <Link href="/method" className="ov-method">
        <span className="kicker">Method</span>
        <span style={{ flex: "1 1 320px", fontSize: 13.5, color: "var(--text2)" }}>A token counts as alive while it has real volume and trades over the past 24 h — see Method. Every number shows its sample size n.</span>
        <span className="ex-link" style={{ position: "static" }}>How we measure →</span>
      </Link>
      <footer className="kpi-sub">Data by CoinGecko API (on-chain pools and minute candles, market), SoSoValue (SOL ETF). Survival numbers from our daily random sample of new launches.</footer>
    </div>
  );
}
