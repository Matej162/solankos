import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { GraduationTheater, League } from "@/components/LaunchpadParts";
import { cached } from "@/lib/server/db";
import { defFrom } from "@/lib/server/overview";
import { survival } from "@/lib/server/survival";
import { launchpadName } from "@/lib/launchpads";
import { BEST_RULE_TEXT, TOO_FEW_LAUNCHPADS, bestOf, type Backing } from "@/lib/core/best";

export const metadata: Metadata = { title: "Launchpads" };
export const revalidate = 600;

type LeagueData = {
  rows: Array<{ launchpad: string; sampled: number; launchesPerDay: number | null; everAlivePct: number; everBacking?: Backing; medianAliveHours: number | null; alive24h: { survival: number; atRisk: number } | null; aliveSoFar?: Record<number, number>; graduated: { k: number; n: number } | null }>;
  dots: Array<{ launchpad: string; reserve: number }>;
  pump: { pGraduate: { pct: number; low: number; high: number; graduated: number; eligible: number }; afterGraduation: Array<{ hours: number; survival: number; atRisk: number }>; perLaunchAfterGraduation: Array<{ hours: number; survival: number }> };
};
type GradFacts = Array<{ launchpad: string; graduated: number; sampled: number; minutesToGraduate: { median: number | null }; within60min: { pct: number }; everAliveAfter: Record<string, { pct: number }> }>;

const fmt = (v: number) => (v < 1 ? `$${v.toFixed(2)}` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(0)}`);
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

export default async function LaunchpadsPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [l, s, g] = await Promise.all([cached<LeagueData>(`league:${def}`), survival(def), cached<{ graduation: GradFacts }>("launchpads")]);
  if (!l || !s) return <div className="content"><h1 className="page-title">Launchpads</h1><p className="section-note">No computed data yet.</p></div>;
  /* PumpSwap (graduated pump.fun tokens, clock from graduation) is listed last and never ranked against launchpads */
  const rows = [...l.rows].sort((a, b) => (a.launchpad === "pumpswap" ? 1 : b.launchpad === "pumpswap" ? -1 : b.sampled - a.sampled));
  const launchRows = rows.filter((r) => r.launchpad !== "pumpswap");
  /* named only under the best-launchpad rule (lib/core/best.ts) */
  const { best, reason: bestWhy } = bestOf(launchRows, (r) => r.everAlivePct, (r) => r.everBacking);
  const none = launchRows.filter((r) => r.everAlivePct === 0);
  const indexed = launchRows.reduce((s, r) => s + (r.launchesPerDay ?? 0), 0);
  const medians = [...new Set(l.dots.map((d) => d.launchpad))].map((lp) => ({ lp, m: median(l.dots.filter((d) => d.launchpad === lp).map((d) => d.reserve))!, n: l.dots.filter((d) => d.launchpad === lp).length })).filter((x) => x.n >= 10).sort((a, b) => b.m - a.m);
  const hi = medians[0], lo = medians.at(-1);
  const p = l.pump;
  const day = p.afterGraduation.find((x) => x.hours === 24);

  const faq = [
    { q: "How is the best launchpad chosen?", a: <p>{`Among launchpads with at least 5 tokens behind their share, the one with the highest share, and only if it passes the whole rule (${BEST_RULE_TEXT}) and at least two launchpads pass it. Otherwise the page says there are too few tokens or too few launchpads to compare yet; a lower launchpad is never named in its place.`}</p> },
    { q: "How do I read the League table?", a: <p>{`Ever alive: the share of sampled tokens that ever had a real market. Alive 24h: the share still alive at 24 h (Kaplan–Meier); after the slash, the tokens still observed and alive; “–” while fewer than 5 are, with how many so far. Median lifetime (*): among tokens that ever had a real market, the age by which half were dead. Graduated (†): the share whose graduation status was read at 24 h or older, k/n after it. Shares are weighted by launches per capture day.`}</p> },
    { q: "Why is PumpSwap at the bottom of the table?", a: <p>A PumpSwap pool is where a pump.fun token moves when it graduates. Its clock starts at graduation, so it is a separate row and never part of a launchpad comparison.</p> },
    { q: "What does “graduated” mean, and why can a graduate be dead?", a: <p>{`A token graduates when its launch curve fills and it moves to a regular pool. The chart shows that new pool's liquidity at its latest read: on some launchpads graduation happens within minutes and the new pool is left almost empty, so "graduated" says little about whether anyone can trade.${g ? ` The table counts every sampled token, whatever its age, without weights; the League table's "Graduated" uses tokens read at 24 h or older, weighted by launches, so the two measure different groups.` : ""}`}</p> },
    { q: "How likely is a pump.fun token to graduate and then live?", a: <p>{`${p.pGraduate.pct.toFixed(1)}% of pump.fun launches graduate (95% CI ${p.pGraduate.low.toFixed(1)}–${p.pGraduate.high.toFixed(1)}%, ${p.pGraduate.graduated} of ${p.pGraduate.eligible} read at 24 h or older).${day ? ` Of those, ${(day.survival * 100).toFixed(1)}% are alive a day after graduating, so ${((p.pGraduate.pct / 100) * day.survival * 100).toFixed(2)}% of all pump.fun launches reach that.` : ""} The PumpSwap line on Survival is therefore conditional on graduating.`}</p> },
    { q: "Does the launch hour matter?", a: <p>On pump.fun the launch hour does not change the odds significantly; the test is on the Odds page.</p> },
    { q: "Where does the data come from?", a: <p>Survival per launchpad comes from our daily random sample of new tokens (CoinGecko on-chain pools and minute OHLCV), weighted by launches wherever launchpads are mixed. Graduation, liquidity and holders come from CoinGecko Token Info and the pool a token moved to.</p> },
  ];
  return (
    <div className="content dz">
      <header className="page-head">
        <div><h1 className="page-title">Launchpads</h1><p className="page-sub">Solana launchpads compared on survival, and what graduation really means.</p></div>
        <DefinitionBadge value={def} />
      </header>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">League table</h2><Info text="Every launchpad's sampled tokens: ever traded, ever alive, alive at 1 h and 24 h, median lifetime and graduation, weighted by launches. Click a row for its curve." /></div>
        <p className="section-note" style={{ margin: 0 }}>
          {best
            ? `Under the ${def} definition, ${launchpadName(best.launchpad)} has the most new tokens that ever had a real market (${best.everAlivePct.toFixed(1)}%, ${best.everBacking!.alive} of ${best.sampled.toLocaleString("en-US")}).`
            : bestWhy === "fewLaunchpads" ? `Under the ${def} definition, ${TOO_FEW_LAUNCHPADS}.` : `Under the ${def} definition, too few tokens to name the launchpad with the most tokens that ever had a real market.`}
          {none.length ? ` None of ${none.map((r) => `${launchpadName(r.launchpad)}'s ${r.sampled}`).join(", ")} sampled tokens did.` : ""}
        </p>
        <League rows={rows} curves={s.curves} all={s.all} indexed={indexed} />
        <span className="src">n={s.pools.toLocaleString("en-US")} sampled tokens · {def}</span>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Graduation theater · liquidity of the new pool</h2><Info text="Liquidity of the pool each sampled graduate moved into, at its latest read, on a log scale; the tick is the median. Curve liquidity before graduation is ignored." /></div>
        {hi && lo && hi !== lo && (
          <p className="section-note" style={{ margin: 0 }}>
            A {launchpadName(lo.lp)} graduate&apos;s new pool holds a median {fmt(lo.m)} of liquidity against {fmt(hi.m)} for a {launchpadName(hi.lp)} graduate: on {launchpadName(lo.lp)}, “graduated” says little about whether anyone can trade.
          </p>
        )}
        <GraduationTheater dots={l.dots} />
        {g && (
          <table className="table" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Launchpad</th><th>Graduated · all sampled‡</th><th>Median time to graduate</th><th>Within 1 h</th><th>Ever alive after ({def})</th></tr></thead>
            <tbody>{g.graduation.map((x) => (<tr key={x.launchpad} style={{ cursor: "default" }}><td>{launchpadName(x.launchpad)}</td><td style={{ textAlign: "left" }}>{x.graduated} of {x.sampled}</td><td>{x.minutesToGraduate.median !== null ? `${x.minutesToGraduate.median.toFixed(1)} min` : "–"}</td><td>{x.within60min.pct.toFixed(0)}%</td><td>{x.everAliveAfter[def]?.pct.toFixed(1)}%</td></tr>))}</tbody>
          </table>
        )}
        <span className="src">{l.dots.length} graduates · ‡ every sampled token, unweighted</span>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="section-head"><h2 className="section-title">pump.fun → PumpSwap</h2><Info text="Graduation share of pump.fun launches read at 24 h or older, and the share of graduates alive a day after graduating (PumpSwap curve)." /></div>
        <p className="section-note" style={{ margin: 0 }}>{`${p.pGraduate.pct.toFixed(1)}% of pump.fun launches graduate (${p.pGraduate.graduated} of ${p.pGraduate.eligible}, 95% CI ${p.pGraduate.low.toFixed(1)}–${p.pGraduate.high.toFixed(1)}%)${day ? `; ${(day.survival * 100).toFixed(1)}% of them are alive a day later.` : "."}`}</p>
        <span className="src">pump.fun · read at 24 h or older · {def}</span>
      </section>
      <Faq title="About Launchpads" items={faq} />
      <footer className="src">Data by CoinGecko API · daily random sample of new launches · see Method.</footer>
    </div>
  );
}
