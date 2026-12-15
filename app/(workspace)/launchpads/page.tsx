import { LaunchpadLabel } from "@/components/LaunchpadMark";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import measuredData from "@/lib/measured/graduation-measured.json";
import { measuredLead, summarizeMeasured, type Measured } from "@/lib/core/graduation-measured";
import { GraduationSecondCard, GraduationTheater, League, type GraduationSecond } from "@/components/LaunchpadParts";
import { cached } from "@/lib/server/db";
import { defFrom } from "@/lib/server/overview";
import { leanCurve, survival } from "@/lib/server/survival";
import { launchpadName } from "@/lib/launchpads";
import { fmtLiquidity, medianOf } from "@/lib/core/liquidity";
import { BEST_RULE_TEXT, TOO_FEW_LAUNCHPADS, bestOf, type Backing } from "@/lib/core/best";
import { defLabel } from "@/lib/core/survival-rules";
import { ciText, kOfN } from "@/lib/core/outlook";

export const metadata: Metadata = { title: "Launchpads" };
export const revalidate = 600;

type LeagueData = {
  rows: Array<{ launchpad: string; sampled: number; launchesPerDay: number | null; everAlivePct: number; everBacking?: Backing; medianAliveHours: number | null; alive24h: { survival: number; atRisk: number } | null; aliveSoFar?: Record<number, number>; graduated: { k: number; n: number } | null }>;
  dots: Array<{ launchpad: string; reserve: number }>;
  pump: { pGraduate: { pct: number; low: number; high: number; graduated: number; eligible: number } };
};
type GradFacts = Array<{ launchpad: string; graduated: number; sampled: number; minutesToGraduate: { median: number | null }; within60min: { pct: number }; everAliveAfter: Record<string, { pct: number }> }>;

/* one rule with Odds (lib/core/liquidity.ts) */
const fmt = fmtLiquidity, median = medianOf;

export default async function LaunchpadsPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [l, s, g] = await Promise.all([cached<LeagueData>(`league:${def}`), survival(def), cached<{ graduation: GradFacts; graduationSecond?: GraduationSecond }>("launchpads")]);
  if (!l || !s) return <div className="content"><h1 className="page-title">Launchpads</h1><p className="section-note">No computed data yet.</p></div>;
  /* launchpads only: the PumpSwap sample is not shown (7 December 2026; the filter also keeps an older cache out) */
  const rows = l.rows.filter((r) => r.launchpad !== "pumpswap").sort((a, b) => b.sampled - a.sampled);
  const launchRows = rows;
  /* named only under the best-launchpad rule (lib/core/best.ts) */
  const { best, reason: bestWhy } = bestOf(launchRows, (r) => r.everAlivePct, (r) => r.everBacking);
  const none = launchRows.filter((r) => r.everAlivePct === 0);
  /* 14 December 2026 (Matej): the headline measures alive at 24 h, as Overview (the curve's 24 h point and what stands
   * behind it, the same best-launchpad rule); "ever had a real market" only until no launchpad has a 24 h point */
  const at24 = s.curves.map((c) => ({ c, p: c.points.find((x) => x.hours === 24) ?? null })).filter((x) => x.p && x.p.backing);
  const best24 = at24.length ? bestOf(at24, (x) => x.p!.survival, (x) => x.p!.backing!) : null;
  const indexed = launchRows.reduce((s, r) => s + (r.launchesPerDay ?? 0), 0);
  const medians = [...new Set(l.dots.map((d) => d.launchpad))].map((lp) => ({ lp, m: median(l.dots.filter((d) => d.launchpad === lp).map((d) => d.reserve))!, n: l.dots.filter((d) => d.launchpad === lp).length })).filter((x) => x.n >= 10).sort((a, b) => b.m - a.m);
  const hi = medians[0], lo = medians.at(-1);
  const pumpDots = l.dots.filter((d) => d.launchpad === "pump-fun").length;
  const p = l.pump;
  /* a small sample (npm run seed) can have no pump.fun launch read at 24 h or older: no share, no crash (14 December 2026) */
  const pgOk = !!p?.pGraduate && p.pGraduate.pct !== null && p.pGraduate.eligible > 0;
  const gs = g?.graduationSecond;
  const measured = summarizeMeasured(measuredData as Measured);

  const faq = [
    { q: "How is the best launchpad chosen?", a: <p>{`Among launchpads with at least 5 tokens behind their share, the one with the highest share, and only if it passes the whole rule (${BEST_RULE_TEXT}) and at least two launchpads pass it. Otherwise the page says there are too few tokens or too few launchpads to compare yet; a lower launchpad is never named in its place.`}</p> },
    { q: "How do I read the League table?", a: <p>{`Ever alive: the share of sampled tokens that ever had a real market. Alive 24 h: the share still alive at 24 h (Kaplan–Meier); after the slash, the tokens still observed and alive; “–” while fewer than 5 are, with how many so far. Median life: among tokens that ever had a real market, the age by which half were dead. Graduated: the share whose graduation status was read at 24 h or older, k/n after it. Shares are weighted by launches per capture day. The chart under the table opens on the launchpad whose curve differs most from all launches.`}</p> },
    { q: "Why is PumpSwap not shown as its own row?", a: <p>Most new PumpSwap pools in our sample are not graduated pump.fun tokens: other tokens open pools there too. So the sample of new PumpSwap pools is not a cohort of graduates, and it is not shown. Graduation is measured directly from the tokens we follow: their graduation time and the pool they moved to.</p> },
    { q: "What does “graduated” mean, and why can a graduate be dead?", a: <p>{`A token graduates when its launch curve fills and it moves to a regular pool. The chart shows that new pool's liquidity at its latest read: on some launchpads graduation happens within minutes and the new pool is left almost empty, so "graduated" says little about whether anyone can trade.${g ? ` The table counts every sampled token, whatever its age, without weights; the League table's "Graduated" uses tokens read at 24 h or older, weighted by launches, so the two measure different groups.` : ""}`}</p> },
    { q: "How likely is a pump.fun token to graduate?", a: !pgOk ? <p>{"pump.fun → PumpSwap: not measured yet (no pump.fun launch read at 24 h or older)."}</p> : <p>{`${p.pGraduate.pct.toFixed(1)}% of pump.fun launches graduate (95% CI ${p.pGraduate.low.toFixed(1)}–${p.pGraduate.high.toFixed(1)}%, ${p.pGraduate.graduated.toLocaleString("en-US")} of ${p.pGraduate.eligible.toLocaleString("en-US")} read at 24 h or older). How long graduates live after it is not shown yet: the sample of new PumpSwap pools is not a cohort of graduates.`}</p> },
    ...(gs ? [{ q: "What happens in the last minute before graduation?", a: <p>{`On pump.fun the curve completes in its last seconds: buyers, many of them bots, take what is left at the curve's highest price, and the token moves to PumpSwap. We read the curve and the new pool apart for every pump.fun graduate in our sample, once, on ${measured.measuredOn}. ${measuredLead(measured)} A buyer by hand rarely catches that minute, and on Odds the lottery counts only peaks on the pool of the entry price.`}</p> }] : []),
    { q: "Does the launch hour matter?", a: <p>On pump.fun the launch hour does not change the odds significantly; the test is on the Odds page.</p> },
    { q: "Where does the data come from?", a: <p>Survival per launchpad comes from our daily random sample of new tokens (CoinGecko on-chain pools and minute OHLCV), weighted by launches wherever launchpads are mixed. Graduation, liquidity and holders come from CoinGecko Token Info and the pool a token moved to.</p> },
  ];
  return (
    <div className="content dz">
      <header className="page-head">
        <div><h1 className="page-title">Launchpads</h1><p className="page-sub">Solana launchpads compared on survival, and what graduation really means.</p></div>
      </header>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">League table</h2><Info text="Every launchpad's sampled tokens: ever alive, alive at 24 h, median life and graduation, weighted by launches. Click a row for its curve." /><span className="mono">{`n=${s.pools.toLocaleString("en-US")} sampled · ${defLabel(def)}`}</span></div>
        <p className="section-note" style={{ margin: 0 }}>
          {best24
            ? best24.best
              ? `Under the ${defLabel(def)} definition, ${launchpadName(best24.best.c.launchpad)} keeps the most of its sampled tokens alive at 24 h: ${(best24.best.p!.survival * 100).toFixed(1)}% (${best24.best.p!.backing!.alive.toLocaleString("en-US")} alive of ${best24.best.p!.backing!.known.toLocaleString("en-US")} observed).`
              : best24.reason === "fewLaunchpads" ? `Under the ${defLabel(def)} definition, ${TOO_FEW_LAUNCHPADS}.` : `Under the ${defLabel(def)} definition, too few tokens alive at 24 h to name the launchpad that keeps the most.`
          : best
            ? `Under the ${defLabel(def)} definition, ${launchpadName(best.launchpad)} has the most new tokens that ever had a real market (${best.everAlivePct.toFixed(1)}%, ${best.everBacking!.alive.toLocaleString("en-US")} of ${best.sampled.toLocaleString("en-US")}).`
            : bestWhy === "fewLaunchpads" ? `Under the ${defLabel(def)} definition, ${TOO_FEW_LAUNCHPADS}.` : `Under the ${defLabel(def)} definition, too few tokens to name the launchpad with the most tokens that ever had a real market.`}
          {none.length ? ` None of ${none.map((r) => `${launchpadName(r.launchpad)}'s ${r.sampled}`).join(", ")} sampled tokens did.` : ""}
        </p>
        <League rows={rows} curves={s.curves.map(leanCurve)} all={leanCurve(s.all)} indexed={indexed} />
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Graduation theater · liquidity of the new pool</h2><Info text="Each dot is one graduate; the white line is the median. Liquidity is measured at our latest read of the new pool, not at graduation. Log scale from $0 to $100k (under 10 cents sits at the left edge). Graduates whose new pool was never read are left out; curve liquidity before graduation is ignored. Base: n counts every sampled graduate whose new pool we read, whatever its age, so it is not the graduation share's count below, which takes only launches read at 24 h or older." /><span className="mono">{`liquidity at our latest read · n=${l.dots.length.toLocaleString("en-US")} graduates`}</span></div>
        <p className="page-sub" style={{ margin: 0 }}>When a bonding curve fills, the token “graduates” to a real pool. How much can you actually trade there?</p>
        {hi && lo && hi !== lo && (
          <p className="section-note" style={{ margin: 0 }}>
            A {launchpadName(lo.lp)} graduate&apos;s new pool holds a median {fmt(lo.m)} of liquidity against {fmt(hi.m)} for a {launchpadName(hi.lp)} graduate: on {launchpadName(lo.lp)}, “graduated” says little about whether anyone can trade.
          </p>
        )}
        <GraduationTheater dots={l.dots} />
        {/* 12 December 2026 (Matej): only the launchpads graduationFacts computes (no rows of "–"), under their own heading */}
        {g && g.graduation.length > 0 && (
          <>
            <h3 className="lp-second-sub">Where graduation is near-instant</h3>
            <div className="tbl-scroll"><table className="table" style={{ fontSize: 12.5 }}>
              <thead><tr><th>Launchpad</th><th>Graduated<Info text="Every sampled token, whatever its age, unweighted; the League table's Graduated uses tokens read at 24 h or older, weighted by launches." /></th><th>Median time to graduate</th><th>Within 1 h</th><th>Ever alive after ({defLabel(def)})</th></tr></thead>
              <tbody>{g.graduation.map((x) => (<tr key={x.launchpad} style={{ cursor: "default" }}><td><LaunchpadLabel id={x.launchpad} /></td><td style={{ textAlign: "left" }}>{x.graduated} of {x.sampled}</td><td>{x.minutesToGraduate.median !== null ? (x.minutesToGraduate.median < 1 ? "<1 min" : `${x.minutesToGraduate.median.toFixed(1)} min`) : "–"}</td><td>{x.within60min.pct !== null ? `${x.within60min.pct.toFixed(0)}%` : "–"}</td><td>{x.everAliveAfter[def]?.pct != null ? `${x.everAliveAfter[def]!.pct.toFixed(1)}%` : "–"}</td></tr>))}</tbody>
            </table></div>
          </>
        )}
      </section>
      {/* pump.fun → PumpSwap is one sentence: it sits in The graduation second (9 December 2026), its own card only without it */}
      {gs ? <GraduationSecondCard d={gs} m={measured} graduates={!pgOk ? <>{"pump.fun → PumpSwap: not measured yet (no pump.fun launch read at 24 h or older)."}</> : <>{`pump.fun → PumpSwap: ${p.pGraduate.pct.toFixed(1)}% of pump.fun launches graduate (${kOfN({ k: p.pGraduate.graduated, n: p.pGraduate.eligible })}).`}<Info text={`Graduation share of pump.fun launches read at 24 h or older (n=${p.pGraduate.eligible.toLocaleString("en-US")}, ${defLabel(def)}). ${ciText(p.pGraduate, 1)} Not the same count as the Graduation theater above${pumpDots ? ` (${pumpDots.toLocaleString("en-US")} pump.fun graduates)` : ""}: there every graduate whose new pool was read counts, whatever its age; here only tokens whose graduation status was read at 24 h or older.`} /></>} /> : (
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">pump.fun → PumpSwap</h2>{pgOk && <Info text={`Graduation share of pump.fun launches read at 24 h or older (n=${p.pGraduate.eligible.toLocaleString("en-US")}, ${defLabel(def)}). ${ciText(p.pGraduate, 1)}`} />}</div>
          <p className="section-note" style={{ margin: 0 }}>{!pgOk ? "pump.fun → PumpSwap: not measured yet (no pump.fun launch read at 24 h or older)." : `pump.fun → PumpSwap: ${p.pGraduate.pct.toFixed(1)}% of pump.fun launches graduate (${kOfN({ k: p.pGraduate.graduated, n: p.pGraduate.eligible })}).`}</p>
        </section>
      )}
      <Faq title="About Launchpads" items={faq} />
    </div>
  );
}
