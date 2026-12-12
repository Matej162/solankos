import { LaunchpadLabel } from "@/components/LaunchpadMark";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { CheckToken } from "@/components/CheckToken";
import { CountUp } from "@/components/CountUp";
import { MiniBars, MiniCurve } from "@/components/MiniCurve";
import { TokenLogo } from "@/components/TokenLogo";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { BEST_RULE_TEXT, MIN_ALIVE, TOO_FEW_LAUNCHPADS, bestOf, observedFor, tooFew } from "@/lib/core/best";
import { lotteryText } from "@/lib/core/odds";
import { CURVE_HOURS, ciText, countsText, gridLabel, kOfN, pairShare } from "@/lib/core/outlook";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { cached } from "@/lib/server/db";
import { asOf, defFrom, memeMovers, overview, sampleText } from "@/lib/server/overview";
import { fmtHours, type SurvivalData } from "@/lib/server/survival";

export const revalidate = 300;
/* the shared link's card: today's Insight of the day (app/api/og/insight, 8 December 2026) */
export const metadata: Metadata = {
  openGraph: { images: [{ url: "/api/og/insight", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", images: ["/api/og/insight"] },
};

/*
 * The landing page (4–5 December 2026). Layout, spacing, type and colours follow Design's "SP Home v2" export
 * (design/); every number and sentence is ours, computed with its n under the same rules as the other pages.
 */

type Share = { k: number; n: number; pct: number | null };
type Reach = { multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null; oneInHigh: number | null };
type Odds = { lottery: Array<{ launchpads: string[]; measured: number; reached: Reach[] }> };
type Life = { address: string | null; symbol: string; launchpad: string; hours: number; graduated?: boolean; image?: string | null };
type Highlights = { floorMinutes: number; cohortSize: number; sampled: number; stillAlive: number; deathsInCohort: number; longest: Life | null; fastestDeath: Life | null; longestList?: Life[]; fastestList?: Life[] };
type Week = { bestWhy?: string; from: string; to: string; capturedDays?: number; capturedHours?: number; sampled: number; everAlive: Share; alive1h: Share & { shown?: boolean }; medianLifeHours: number | null; bestLaunchpad: { launchpad: string; k: number; n: number; pct: number } | null };
type Etf = { tickers: string[]; days: Array<{ date: string; total: { flow: { value: number | null; reason?: string } } }> };

/* shares: one decimal under 10 %, whole above */
const pct = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`);
const n = (v: number) => Math.round(v).toLocaleString("en-US");
const usd = (v: number | null | undefined) => (v === null || v === undefined ? "–" : Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${v.toFixed(2)}`);
const flow = (v: number) => v === 0 ? "$0" : `${v < 0 ? "−" : "+"}$${Math.abs(v) >= 1e9 ? `${(Math.abs(v) / 1e9).toFixed(2)}B` : `${(Math.abs(v) / 1e6).toFixed(1)}M`}`;
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const change = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? <span className="ov-delta" style={{ color: "var(--dim)" }}>–</span> : <span className={`ov-delta ${v >= 0 ? "up" : "down"}`}>{v >= 0 ? "▲" : "▼"} {Math.abs(v).toFixed(1)}% 24h</span>);
/* a pump.fun launch that graduated is named so; its age still runs from launch here */
const padLabel = (l: Life) => (l.launchpad === "pump-fun" && l.graduated ? "pump.fun (graduated)" : launchpadName(l.launchpad));
/* the horizons a conditional share may compare (each needs MIN_ALIVE tokens alive) */
const HORIZONS = [1, 3, 6, 12, 24, 48, 72, 168];
const short = (h: number) => (h === 0 ? "launch" : h < 48 ? `${h}h` : `${h / 24}d`);
/* kill-zone bin edges (scripts/pulse/workspace.ts BINS), for "red up to the median" as in the design */
const BIN_FROM = [0, 5 / 60, 0.25, 1, 3, 6, 12, 24, 72, 168];
/* Highlights card rows and the ETF card's bar height (12 December 2026): fill the card's height without growing it */
const GAINERS = 7;
const ETF_BARS_HEIGHT = 130;

/** One Explore card: the whole card opens its page (stretched link); charts inside stay hoverable. */
function Card({ href, kicker, action, info, grow = 1, basis = 300, children }: { href: string; kicker: string; action: string; info?: React.ReactNode; grow?: number; basis?: number; children: React.ReactNode }) {
  return (
    <section className="ex-card" style={{ flex: `${grow} 1 ${basis}px` }}>
      {/* the grey footers were removed (12 December 2026); what they said is in the kicker's "i" */}
      <div className="ex-head"><span className="ex-kicker" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{kicker}{info && <span style={{ position: "relative", zIndex: 2, display: "inline-flex" }}><Info text={info} /></span>}</span><Link href={href} className="ex-link">{action} →</Link></div>
      {children}
    </section>
  );
}

export default async function OverviewPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [o, movers, surv, odds, hl, wk, etf] = await Promise.all([
    overview(def), memeMovers(), cached<SurvivalData>(`survival:${def}`), cached<Odds>(`odds:${def}`),
    cached<Highlights>(`highlights:${def}`), cached<{ current: Week }>(`weekly:${def}`), cached<{ tickers: string[]; days: Etf["days"] }>("etf"),
  ]);
  const defName = def === "strict" ? "Strict" : "Loose";

  /* ---- hero card: pump.fun alone, plain counts (lib/core/outlook.ts): A → B between horizons with MIN_ALIVE alive;
   * k of n = alive at B of the tokens alive at A that had time to reach B ---- */
  const pf = surv?.curves.find((c) => c.launchpad === "pump-fun") ?? null;
  const shownH = HORIZONS.filter((h) => (pf?.plain?.[h]?.[0] ?? 0) >= MIN_ALIVE);
  const B = shownH.at(-1) ?? null;
  const A = B !== null ? (B >= 72 && shownH.includes(24) ? 24 : 1) : null;
  const pair = A !== null && B !== null && B > A ? pairShare(pf?.pairs, A, B) : null;
  const cond = pair && pair.k >= MIN_ALIVE ? { A: A!, B: B!, ...pair } : null;
  /* the card's line in the headline's units: 100 % at A, then the share still alive at each hour up to B (k of n each,
   * every point with MIN_ALIVE alive) */
  const heroPoints = cond ? [
    { x: cond.A, y: 1, tip: `At ${gridLabel(cond.A)}: the tokens still alive (100%)` },
    ...CURVE_HOURS.filter((t) => t > cond.A && t <= cond.B).map((t) => ({ t, s: pairShare(pf?.pairs, cond.A, t) }))
      .filter((x) => x.s && x.s.k >= MIN_ALIVE).map(({ t, s }) => ({ x: t, y: s!.share, tip: `At ${gridLabel(t)}: ${pct(s!.share * 100)} still alive · ${countsText(s!)}` })),
  ] : [];
  const heroTicks = cond ? [cond.A, ...HORIZONS.filter((h) => h > cond.A && h < cond.B), cond.B] : [];

  /* ---- today's sample: the latest daily capture, three parts ---- */
  const cohort = o.pulse?.cohort ?? null;
  const today = cohort?.today ?? null;

  /* ---- Survival card: median lifetime among ever alive, kill zone up to the observed bins ---- */
  const kz = surv?.killZone.all ?? null;
  const median = kz?.deathQuartilesAmongAlive[1] ?? null;
  const shownBins = (kz?.histogram ?? []).map((b, i) => ({ ...b, from: BIN_FROM[i] ?? 0 })).filter((b) => !b.tooFew);
  const hiddenBins = (kz?.histogram ?? []).length - shownBins.length;
  const medianBin = median === null ? -1 : shownBins.findLastIndex((b) => b.from <= median);

  /* ---- Odds card: all launches (no PumpSwap), weighted; the "1 in N" rule of lib/core/odds.ts ---- */
  const lot = odds?.lottery[0] ?? null;
  const r10 = lot?.reached.find((r) => r.multiple === 10) ?? null;
  const t10 = r10 ? lotteryText(r10) : null;
  const oddsLead = !r10 || !t10 ? "No measured launches yet." : t10.kind === "point"
    ? `${t10.main} new tokens reached 10× their price in minutes 5–15.`
    : t10.kind === "few" ? `${t10.main} reached 10× their price in minutes 5–15.`
      : `None of ${n(r10.n)} measured new tokens reached 10× their price in minutes 5–15.`;

  /* ---- Launchpads card (5 December 2026), PumpSwap out (its clock starts at graduation), weighted by launches:
   * alive at 24 h once at least one launchpad has MIN_ALIVE tokens alive at 24 h; until then "ever had a real
   * market", as on the League table. A launchpad is named best only under the best-launchpad rule. ---- */
  const curvesLp = (surv?.curves ?? []).filter((c) => c.launchpad !== "pumpswap");
  const funnelOf = (id: string) => (surv?.funnel ?? []).find((f) => f.launchpad === id);
  const at24 = curvesLp.some((c) => c.points.some((x) => x.hours === 24));
  type LpRow = { id: string; pools: number; v: number | null; text: string; backing: { alive: number; known: number; topWindowShare: number | null } | null };
  const lpRows: LpRow[] = curvesLp.map((c): LpRow => {
    if (at24) {
      const p = c.points.find((x) => x.hours === 24) ?? null;
      return { id: c.launchpad, pools: c.pools, v: p ? p.survival : null, text: p ? pct(p.survival * 100) : `– (${c.aliveSoFar?.[24] ?? 0} so far)`, backing: p?.backing ?? null };
    }
    const f = funnelOf(c.launchpad);
    return { id: c.launchpad, pools: c.pools, v: c.everAlivePct / 100, text: `${pct(c.everAlivePct)} · ${f?.everAlive ? n(f.everAlive.k) : "–"} of ${n(c.pools)}`, backing: f?.everBacking ?? null };
  }).sort((a, b) => (b.v ?? -1) - (a.v ?? -1) || b.pools - a.pools);
  const withValue = lpRows.filter((r) => r.v !== null);
  const { best, reason: bestWhy } = bestOf(withValue, (r) => r.v!, (r) => r.backing);
  const few = bestWhy === "fewLaunchpads";
  const lpMax = Math.max(1e-9, ...withValue.map((r) => r.v!));
  const pumpRow = lpRows.find((r) => r.id === "pump-fun");
  const lpLead = at24
    ? (best ? `${launchpadName(best.id)} keeps the most of its sampled tokens alive at 24 h: ${pct(best.v! * 100)} (${n(best.backing!.alive)} alive of ${n(best.backing!.known)} observed).` : few ? `${pumpRow?.v != null ? `pump.fun: ${pct(pumpRow.v * 100)} alive at 24 h; ` : ""}${TOO_FEW_LAUNCHPADS}.` : `Too few tokens alive at 24 h to name a best launchpad (${BEST_RULE_TEXT}).`)
    : best
      ? `${launchpadName(best.id)}: ${pct(best.v! * 100)} of tokens ever had a real market, the most of any launchpad${pumpRow && best.id !== "pump-fun" ? `; pump.fun: ${pct(pumpRow.v! * 100)}` : ""}.`
      : `${pumpRow ? `pump.fun: ${pct(pumpRow.v! * 100)} of tokens ever had a real market` : "Ever had a real market, by launchpad"}; ${few ? TOO_FEW_LAUNCHPADS : `too few tokens to name the launchpad with the most (${BEST_RULE_TEXT})`}.`;

  /* ---- lifespans ---- */
  const longest = hl?.longestList ?? (hl?.longest ? [hl.longest] : []);
  const fastest = hl?.fastestList ?? (hl?.fastestDeath ? [hl.fastestDeath] : []);

  /* ---- Highlights: top gainers among the 150 most-traded memecoins (no token age: it would cost a call per coin) ---- */
  const gainers = movers.filter((m) => m.h24 !== null).sort((a, b) => b.h24! - a.h24!).slice(0, GAINERS);

  /* ---- SOL ETF: the last 14 days of the record, gaps hatched ---- */
  const etfDays = (etf?.days ?? []).slice(-14);
  const published = etfDays.filter((d) => d.total.flow.value !== null);
  const inflowDays = published.filter((d) => d.total.flow.value! > 0).length;
  const gaps = etfDays.length - published.length;
  const etfLead = etfDays.length ? `Spot SOL ETFs took net inflows on ${inflowDays} of the ${published.length} published days in the last ${etfDays.length}${gaps ? ` (${gaps} not published)` : ""}.` : "No ETF data yet.";

  const w = wk?.current ?? null;
  const etfLast = o.etfLatest;

  return (
    <div className="content ov">
      <section className="ov-hero" data-screen-label="Hero">
        <div className="ov-ring" aria-hidden />
        <div className="ov-hero-inner">
          <div className="ov-hero-main">
            <span className="ov-eyebrow">Solana Pulse · memecoin survival, measured</span>
            <h1 className="ov-title">How long does a memecoin <span className="sol-text">really live?</span></h1>
            <p className="ov-sub">Paste any Solana token. We compare it with {surv ? n(surv.pools) : "the"} tokens from the same launchpad at the same age, and show how many of them were still trading later.</p>
            <CheckToken hero button="Open token report" />
            <div className="ov-steps">
              {[
                ["01", "Paste the address", "Any token from pump.fun, Meteora DBC, Raydium LaunchLab, Bags, LetsBonk or Moonit."],
                ["02", "We find its cohort", "Same launchpad, same age. For a graduated pump.fun token we have no reliable cohort yet."],
                ["03", "See what happened", "How many of that cohort were still alive later, with n. A record, not a forecast."],
              ].map(([k, t, d]) => (<div key={k} className="ov-step"><span className="mono">{k}</span><b>{t}</b><span>{d}</span></div>))}
            </div>
          </div>

          <div className="ov-hero-side">
            <div className="ov-glow" aria-hidden />
            <div className="ov-curve-card">
              <div className="ov-curve-head">
                <b>pump.fun survival</b>
                <Info text={<>Of the pump.fun tokens alive at {cond ? gridLabel(cond.A) : "A"} that were read at least {cond ? gridLabel(cond.B) : "B"} after creation (time to reach it, whatever happened), how many were still alive then. A token counts as alive while it has real volume and trades over the past 24 h. Only ages with at least {MIN_ALIVE} tokens alive are shown{pf?.observedHours !== undefined ? `; ${observedFor(pf.observedHours)}` : ""}. Plain counts.{cond ? ` ${ciText(cond)}` : ""} {defName} definition, daily capture; n = {pf ? n(pf.pools) : "–"} pump.fun tokens.</>} />
              </div>
              {cond ? (
                <div className="ov-curve-body">
                  <p>Of pump.fun tokens still alive at <b>{gridLabel(cond.A)}</b>, this many were still alive at <b>{gridLabel(cond.B)}</b>:</p>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}><span className="ov-big"><CountUp text={pct(cond.share * 100)} /></span><span className="mono ov-kn">{kOfN(cond)}</span></div>
                </div>
              ) : (
                <div className="ov-curve-body"><p>Of pump.fun tokens alive at 1 h: {tooFew(pf?.aliveSoFar?.[1] ?? 0)}.</p></div>
              )}
              {cond && heroPoints.length > 1 && (
                <div style={{ padding: "4px 18px 0" }}>
                  <MiniCurve bare points={heroPoints} xMin={cond.A} xMax={cond.B} height={132} color="#14F195" label={`Share of pump.fun tokens alive at ${gridLabel(cond.A)} still alive at each later hour up to ${gridLabel(cond.B)}`}
                    xTicks={heroTicks.map((h) => ({ x: h, label: short(h) }))}
                    dots={[{ x: cond.A, label: short(cond.A) }, { x: cond.B, label: short(cond.B) }]} />
                </div>
              )}
              <div className="ov-curve-foot"><span /><Link href="/survival" className="ex-link">Open survival →</Link></div>
            </div>
          </div>

          <div className="ov-today">
            <span className="ov-today-label"><span className="ov-pulse" />Today&apos;s sample</span>
            {today && cohort ? (
              <>
                <span className="ov-today-big"><b><CountUp text={n(cohort.eligible1h)} /></b> new tokens</span>
                <div className="ov-stack" role="img" aria-label={`Today's sample: ${pct(today.never.pct)} never had a real market, ${pct(today.died.pct)} had one and died, ${today.alive.pct !== null ? pct(today.alive.pct) : `${n(today.alive.k)} tokens`} still alive`}>
                  {/* weighted widths; the three parts make up the whole sample, so a hidden "still alive" share is the
                      rest; a small part keeps a visible minimum width (CSS .ov-seg) */}
                  <div className="ov-seg ov-seg-never" style={{ flexGrow: today.never.pct ?? 0 }} />
                  <div className="ov-seg ov-seg-died" style={{ flexGrow: today.died.pct ?? 0 }} />
                  <div className="ov-seg ov-seg-alive" style={{ flexGrow: Math.max(0, 100 - (today.never.pct ?? 0) - (today.died.pct ?? 0)) }} />
                </div>
                <span className="ov-today-big"><i className="ov-key ov-seg-never" /><b style={{ color: "var(--muted)" }}><CountUp text={pct(today.never.pct)} /></b> never had a real market</span>
                <span className="ov-today-big"><i className="ov-key ov-seg-died" /><b style={{ color: "var(--down)" }}><CountUp text={pct(today.died.pct)} /></b> had one and died</span>
                <span className="ov-today-big"><i className="ov-key ov-seg-alive" /><b style={{ color: "#14F195" }}><CountUp text={today.alive.pct !== null ? pct(today.alive.pct) : String(today.alive.k)} /></b> still alive</span>
                <Info text={`${defName} definition · weighted by launches · PumpSwap left out · ${sampleText(cohort)}, tokens 1 h+ old at their last read${today.alive.pct === null ? ` · still alive: ${n(today.alive.k)} tokens, too few for a share` : ""}`} />
              </>
            ) : <span className="section-note">No daily sample yet.</span>}
          </div>
        </div>
      </section>

      <section className="ov-strip" aria-label="Market">
        <Link href="/market#sol" className="ov-strip-cell"><span className="ov-strip-label">SOL price<span>→</span></span><b className="ov-strip-val"><TokenLogo src={o.logos.sol} symbol="SOL" size={20} />{o.sol ? `$${o.sol.usd.toFixed(2)}` : "–"}</b>{change(o.sol?.usd_24h_change)}</Link>
        <Link href="/market#memecoins" className="ov-strip-cell"><span className="ov-strip-label">Solana memecoins<span>→</span></span><b>{usd(o.meme?.market_cap)}</b>{change(o.meme?.market_cap_change_24h)}</Link>
        <Link href="/etf" className="ov-strip-cell"><span className="ov-strip-label">SOL ETF net flow<span>→</span></span><b className={etfLast && etfLast.total.flow.value! > 0 ? "up" : etfLast && etfLast.total.flow.value! < 0 ? "down" : ""}>{etfLast ? flow(etfLast.total.flow.value!) : "–"}</b><span className="ov-delta" style={{ color: "var(--muted)" }}>{etfLast ? `${day(etfLast.date)} · SoSoValue` : "no published day"}</span></Link>
        <Link href="/market#stablecoins" className="ov-strip-cell"><span className="ov-strip-label">Stablecoins on Solana<span>→</span></span><b className="ov-strip-val"><span className="ov-logo-pair"><TokenLogo src={o.logos.usdc} symbol="USDC" size={20} /><TokenLogo src={o.logos.usdt} symbol="USDT" size={20} /></span>{usd(o.supply)}</b>{o.stableChange !== null ? change(o.stableChange) : <span className="ov-delta" style={{ color: "var(--muted)" }}>USDC + USDT on Solana</span>}</Link>
      </section>

      <div className="ov-explore-head"><h2>Explore</h2></div>

      <div className="ex-grid">
        <Card href="/survival" kicker="Survival" action="Open survival" grow={2} basis={560} info={kz ? `Time of death, ${defName} definition: ${n(kz.deathsObserved)} deaths of ${n(kz.everAlive)} tokens that ever had a real market · n = ${n(kz.pools)} new launches.` : undefined}>
          <div className="ex-split">
            <div style={{ flex: "1 1 200px", display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="ex-label" style={{ color: "var(--down)" }}>Median lifetime</span>
              <span className="ex-num">{median !== null ? fmtHours(median) : "–"}</span>
              <p className="ex-text">{median !== null ? `Half of the new tokens that ever had a real market were dead within ${fmtHours(median)} (Kaplan–Meier: tokens still alive count as alive).` : `Median lifetime not shown: ${tooFew(kz?.everAlive ?? 0)}.`}</p>
            </div>
            <div style={{ flex: "1.4 1 280px", display: "flex", flexDirection: "column", gap: 6 }}>
              <MiniBars label="Time of death of tokens that ever had a real market" height={120}
                bars={shownBins.map((b, i) => ({ key: b.label, v: b.share ?? 0, hatch: !!b.belowFloor, color: i <= medianBin ? "var(--down)" : "var(--seg)",
                  tip: b.belowFloor ? `${b.label}: below the measurement floor (about ${kz?.floorMinutes} min), a death this early cannot be seen` : `${b.label}: ${pct((b.share ?? 0) * 100)} of observed deaths (${b.k} tokens)${b.partlyBelowFloor ? `; partly below the measurement floor (about ${kz?.floorMinutes} min)` : ""}` }))} />
              <div className="mono ex-axis"><span>{shownBins[0]?.label}</span><span>{shownBins.at(-1)?.label}</span></div>
            </div>
          </div>
        </Card>

        <Card href="/odds" kicker="Odds" action="Open odds" info={lot ? `${t10 && t10.kind !== "point" && r10?.oneInLow ? `Even in the most optimistic reading, no better than about 1 in ${n(r10.oneInLow)}. ` : ""}n =${n(lot.measured)} measured new tokens · base: their price in minutes 5–15 · peaks before graduation.` : undefined}>
          <p className="ex-lead">{oddsLead}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: "auto" }}>
            {(lot?.reached ?? []).map((r) => {
              const t = lotteryText(r, true);
              const share = r.n ? (r.k / r.n) * 100 : 0;
              return (
                <div key={r.multiple} className="ex-row">
                  <span className="mono" style={{ fontWeight: 600, fontSize: 13 }}>{r.multiple.toLocaleString("en-US")}×</span>
                  <div className="ex-track">{t.kind === "point" && <div style={{ width: `${Math.max(2, Math.min(100, ((Math.log10(share) + 2) / 4) * 100))}%`, background: "linear-gradient(90deg,#9945FF,#14F195)" }} />}</div>
                  <span style={{ textAlign: "right", fontSize: 12.5, fontWeight: 500, color: t.kind === "point" ? "var(--text)" : "var(--dim)" }}>{t.main}</span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card href="/launchpads" kicker="Launchpads" action="Compare" info={`${at24 ? "Share alive at 24 h" : `Share that ever had a real market (no launchpad has ${MIN_ALIVE} tokens alive at 24 h yet)`}, ${defName} definition, weighted by launches.`}>
          <p className="ex-lead">{lpLead}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 11, marginTop: "auto" }}>
            {lpRows.slice(0, 5).map((r) => (
              <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <div style={{ display: "flex", justifyContent: "space-between", font: "500 12.5px/1 var(--font-geist), sans-serif" }}><LaunchpadLabel id={r.id} size={13} /><span className="mono" style={{ color: r.v !== null ? "var(--text)" : "var(--dim)" }}>{r.text}</span></div>
                <div className="ex-track" style={{ height: 6, borderRadius: 3 }}>{r.v !== null && <div style={{ width: `${Math.max(2, (r.v / lpMax) * 100)}%`, background: launchpadColor(r.id), borderRadius: 3 }} />}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card href="/highlights" kicker="Lifespans" action="Open highlights" info={hl ? `Longest alive: from every daily capture (${n(hl.stillAlive)} alive of ${n(hl.sampled)}). Fastest death: today's sample (${n(hl.deathsInCohort)} deaths of ${n(hl.cohortSize)}); measurement floor ${hl.floorMinutes} min.` : undefined}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="ex-sub" style={{ color: "var(--up)" }}>Longest alive</span>
            {longest.map((l) => (<div key={l.symbol + l.hours} className="ex-life"><TokenLogo src={l.image} symbol={l.symbol} size={20} /><b>${l.symbol}</b><span>{padLabel(l)}</span><span className="mono">{fmtHours(l.hours)}</span></div>))}
            {!longest.length && <span className="ex-note">No sampled token is alive.</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="ex-sub" style={{ color: "var(--down)" }}>Fastest death<Info text={hl ? `Measurement floor: a token needs ${hl.floorMinutes} traded minutes to count as alive, so no death before about ${hl.floorMinutes} min can be seen.` : "Measurement floor"} /></span>
            {fastest.map((l) => (<div key={l.symbol + l.hours} className="ex-life"><TokenLogo src={l.image} symbol={l.symbol} size={20} /><b>${l.symbol}</b><span>{padLabel(l)}</span><span className="mono">{fmtHours(l.hours)}</span></div>))}
            {!fastest.length && <span className="ex-note">No death in today&apos;s sample.</span>}
          </div>
        </Card>

        <Card href="/highlights" kicker="Highlights" action="Open highlights" info={`Top gainers in 24 h among the 150 most-traded Solana memecoins${asOf(movers) ? ` · ${asOf(movers)}` : ""}.`}>
          <p className="ex-lead">{gainers[0] ? `${gainers[0].name} leads the most-traded Solana memecoins with ${gainers[0].h24! >= 0 ? "+" : ""}${gainers[0].h24!.toFixed(1)}% in 24 h.` : "Market data unavailable right now."}</p>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {gainers.map((m) => (<div key={m.id} className="ex-life"><TokenLogo src={m.image} symbol={m.symbol} size={20} /><b>{m.name}</b><span>{m.symbol}</span><span className={`mono ${m.h24! >= 0 ? "up" : "down"}`}>{m.h24! >= 0 ? "+" : ""}{m.h24!.toFixed(1)}%</span></div>))}
          </div>
        </Card>

        <Card href="/etf" kicker="SOL ETF" action="Open ETFs" info={`Daily net flow of ${etf?.tickers.length ?? "–"} US spot SOL ETFs (SoSoValue) · hatched: not published.`}>
          <p className="ex-lead">{etfLead}</p>
          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
            <MiniBars signed height={ETF_BARS_HEIGHT} label="Daily net flows of US spot SOL ETFs"
              bars={etfDays.map((d) => ({ key: d.date, v: d.total.flow.value, tip: `${day(d.date)}: ${d.total.flow.value === null ? "not published" : flow(d.total.flow.value)}` }))} />
            <div className="mono ex-axis"><span>{etfDays[0] ? day(etfDays[0].date) : ""}</span><span>{etfDays.at(-1) ? day(etfDays.at(-1)!.date) : ""}</span></div>
          </div>
        </Card>

        <Card href="/weekly" kicker="Weekly report" action="Read report">
          <p className="ex-lead">{w ? `${day(w.from)}–${day(new Date(Date.parse(w.to) - 86_400_000).toISOString())}: ${n(w.sampled)} new tokens sampled, ${defName.toLowerCase()} definition.` : "No weekly data yet."}{w && w.capturedDays !== undefined && w.capturedDays < 7 && <span style={{ position: "relative", zIndex: 2, marginLeft: 6, verticalAlign: "middle" }}><Info text={`Partial week. Captured on ${w.capturedDays} of the 7 days (${Math.round(w.capturedHours ?? 0)} h of capture windows); the numbers describe only those hours.`} /></span>}</p>
          {/* partial week: an "i" at the end of the lead, no yellow badge (9 December 2026) */}
          {w && (
            <div className="ex-tiles" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))" }}>
              <div><b>{pct(w.everAlive.pct)}</b><span>ever had a real market</span></div>
              <div><b>{w.alive1h.shown !== false && w.alive1h.pct !== null ? pct(w.alive1h.pct) : "–"}</b><span>{w.alive1h.shown !== false && w.alive1h.pct !== null ? "alive at 1 h" : `alive at 1 h: ${tooFew(w.alive1h.k)}`}</span></div>
              <div><b>{w.medianLifeHours !== null ? fmtHours(w.medianLifeHours) : "–"}</b><span>median lifetime, ever alive</span></div>
            </div>
          )}
        </Card>
      </div>

      <Faq title="About Overview" items={[
        { q: "What is “Today's sample”?", a: <p>{cohort ? `Each capture takes a random sample of the new tokens of its window on every launchpad except PumpSwap (the daily capture, and a catch-up window when a run was missed). Today's sample joins every window of the last ~24 h: ${sampleText(cohort)}, counting tokens at least an hour old at their last read; the three parts are weighted by how many tokens each launchpad launches.` : "Our daily random sample of new launches; none yet."}</p> },
        { q: "What does “alive” mean?", a: <p>{`A token counts as alive while it has real volume and trades over the past 24 hours (the ${defName.toLowerCase()} definition; switch it in the sidebar). Its lifetime runs from launch to its last real trade.`}</p> },
        { q: "What does “k of n” and the 95% interval mean?", a: <p>k of n is how many tokens counted (k) out of how many could have (n): on the pump.fun card, the tokens alive at the later age out of those alive at the first that had time to get there. The 95% interval is the range the true share most likely sits in, given only n tokens.</p> },
        { q: "Why do the kill zone and the curves stop early?", a: <p>{`A number needs at least ${MIN_ALIVE} sampled tokens alive at that age. The daily capture started on 1 Dec 2026, so older ages fill in as the sample ages${kz?.observedHours !== undefined ? ` (${observedFor(kz.observedHours)})` : ""}.${hiddenBins > 0 ? ` The kill zone shows ages up to ${shownBins.at(-1)?.label} so far.` : ""}`}</p> },
        { q: "Why does the Launchpads card change what it shows?", a: <p>{`It shows the share alive at 24 h once at least one launchpad has ${MIN_ALIVE} sampled tokens alive at 24 h; until then it shows the share that ever had a real market. A launchpad is named best only when at least two launchpads pass the rule (${BEST_RULE_TEXT}).`}</p> },
        { q: "Why is PumpSwap left out?", a: <p>Most new PumpSwap pools in our sample are not graduated pump.fun tokens: other tokens open pools there too. So new PumpSwap pools are neither counted as launches nor shown as a group of graduates; graduation is measured directly from the tokens we follow, on the Launchpads page.</p> },
        { q: "Where does the data come from?", a: <p>Launch numbers come from our daily random sample of new tokens on each launchpad (CoinGecko on-chain pools and minute OHLCV), weighted by launches so each launchpad counts as much as it launches; PumpSwap is left out of them. Market numbers and movers come from the CoinGecko API, SOL ETF flows from SoSoValue.</p> },
      ]} />

      <Link href="/method" className="ov-method">
        <span className="ex-kicker">Method</span>
        <span className="ov-method-text">A token counts as alive while it has real volume and trades over the past 24 h — see Method. Every number shows its sample size n.</span>
        <span className="ex-link">How we measure →</span>
      </Link>
    </div>
  );
}
