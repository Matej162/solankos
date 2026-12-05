import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { DefinitionBadge } from "@/components/DefinitionBadge";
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

  return (
    <div className="content">
      <header className="page-head">
        <div><h1 className="page-title">Launchpads</h1><p className="page-sub">Solana launchpads compared on survival, and what graduation really means.</p></div>
        <DefinitionBadge value={def} />
      </header>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">League table</h2><span className="kicker">Sample n={s.pools.toLocaleString("en-US")} pools · {def} · click a row</span></div>
        <p className="section-note" style={{ margin: 0 }}>
          {best
            ? `Under the ${def} definition, ${launchpadName(best.launchpad)} has the most new tokens that ever had a real market (${best.everAlivePct.toFixed(1)}%, ${best.everBacking!.alive} of ${best.sampled.toLocaleString("en-US")}; ranked: launchpads with ${BEST_RULE_TEXT}).`
            : bestWhy === "fewLaunchpads" ? `Under the ${def} definition, ${TOO_FEW_LAUNCHPADS} (naming the launchpad with the most needs at least two that pass: ${BEST_RULE_TEXT}).` : `Under the ${def} definition, too few tokens to name the launchpad with the most tokens that ever had a real market (${BEST_RULE_TEXT}).`}
          {none.length ? ` None of ${none.map((r) => `${launchpadName(r.launchpad)}'s ${r.sampled}`).join(", ")} sampled tokens did.` : ""}
        </p>
        <League rows={rows} curves={s.curves} all={s.all} indexed={indexed} />
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Graduation theater · liquidity of the new pool</h2><span className="kicker">{l.dots.length} graduates in the sample</span></div>
        {hi && lo && hi !== lo && (
          <p className="section-note" style={{ margin: 0 }}>
            A {launchpadName(lo.lp)} graduate&apos;s new pool holds a median {fmt(lo.m)} of liquidity against {fmt(hi.m)} for a {launchpadName(hi.lp)} graduate: on {launchpadName(lo.lp)}, “graduated” says little about whether anyone can trade.
          </p>
        )}
        <GraduationTheater dots={l.dots} />
        <span className="kpi-sub">Liquidity of the pool each sampled graduate moved into, at its latest read (no liquidity history exists), log scale; tick = median; rows with at least one graduate. Curve liquidity before graduation is ignored.</span>
        {g && (
          <table className="table" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Launchpad</th><th>Graduated · all sampled‡</th><th>Median time to graduate</th><th>Within 1 h</th><th>Ever alive after ({def})</th></tr></thead>
            <tbody>{g.graduation.map((x) => (<tr key={x.launchpad} style={{ cursor: "default" }}><td>{launchpadName(x.launchpad)}</td><td style={{ textAlign: "left" }}>{x.graduated} of {x.sampled}</td><td>{x.minutesToGraduate.median !== null ? `${x.minutesToGraduate.median.toFixed(1)} min` : "–"}</td><td>{x.within60min.pct.toFixed(0)}%</td><td>{x.everAliveAfter[def]?.pct.toFixed(1)}%</td></tr>))}</tbody>
          </table>
        )}
        {g && <span className="kpi-sub">‡ Every sampled token, whatever its age when its status was read, counted without weights. The League table&apos;s “Graduated” (†) uses only tokens read at 24 h or older and weights them by launches, so the two numbers measure different groups and are not a contradiction.</span>}
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="section-head"><h2 className="section-title">pump.fun → PumpSwap</h2><span className="kicker">Conditional on graduating · {def}</span></div>
        <p className="section-note" style={{ margin: 0 }}>
          {p.pGraduate.pct.toFixed(1)}% of pump.fun launches graduate (95% CI {p.pGraduate.low.toFixed(1)}–{p.pGraduate.high.toFixed(1)}%, {p.pGraduate.graduated} of {p.pGraduate.eligible} read at 24 h or older).
          {day ? ` Of those that graduate, ${(day.survival * 100).toFixed(1)}% are alive a day after graduating, so ${((p.pGraduate.pct / 100) * day.survival * 100).toFixed(2)}% of all pump.fun launches reach that.` : ""} The PumpSwap curve on Survival is therefore conditional on graduating.
        </p>
        <span className="kpi-sub">Launch hour, which does not change the odds significantly on pump.fun, is on the <Link href="/odds" style={{ textDecoration: "underline" }}>Odds</Link> page.</span>
      </section>
      <footer className="kpi-sub">From our daily random sample of new pools; graduation from CoinGecko Token Info and the migrated pool. Data by CoinGecko API.</footer>
    </div>
  );
}
