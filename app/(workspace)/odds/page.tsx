import type { Metadata } from "next";
import { cookies } from "next/headers";
import { OddsTabs } from "@/components/OddsTabs";
import { Ladder, type Chasing, type LotteryRow, type PoolLiquidity, type Reach, type Traits } from "@/components/OddsDesign";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { defFrom } from "@/lib/server/overview";
import { GT_SCORE_TEXT, LOTTERY_RULE, TRAIT_RULE, lotteryText, lotteryTip } from "@/lib/core/odds";
import { fmtLiquidity } from "@/lib/core/liquidity";

export const metadata: Metadata = { title: "Odds" };
export const revalidate = 600;

type Lottery = LotteryRow;
type Odds = {
  lottery: Lottery[];
  traits: Traits; traitsLaunches?: Traits;
  chasing?: Chasing; chasingLaunches?: Chasing;
  newPoolLiquidity?: PoolLiquidity;
  doublesAtGraduation?: Array<{ launchpads: string[]; doubled: number; atGraduation: number }>;
  launchHour: Array<{ launchpads: string[]; pools: number; hours: Array<{ hour: number; n: number; k: number }>; byHour: { pValue: number; minExpected: number } }>;
};

const n = (v: number) => Math.round(v).toLocaleString("en-US");

/** A lottery card (Design's look): "1 in N" from 5 tokens, else the count and the best case (lib/core/odds.ts). */
function Card({ r, measured, rarest }: { r: Reach; measured: number; rarest: boolean }) {
  const c = lotteryText(r, true);
  /* 12 December 2026: the interval only in the "i", in plain words (lotteryTip) */
  return (
    <div className="dz-kpi" data-tone={rarest ? "acc" : undefined} data-rarest={rarest || undefined}>
      <span className="dz-kpi-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{`Chance of ${r.multiple.toLocaleString("en-US")}×`}<Info text={lotteryTip(r, true)} /></span>
      <span className="dz-kpi-value" style={c.kind === "point" ? undefined : { fontSize: 17, lineHeight: 1.25 }}>{c.main}</span>
      <span className="dz-kpi-foot"><span>{c.kind === "point" ? `${n(r.k)} of ${n(r.n)}` : ""}</span><span className="mono">{`n=${n(measured)}`}</span></span>
    </div>
  );
}

export default async function OddsPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const d = await cached<Odds>(`odds:${def}`);
  if (!d) return <div className="content dz"><h1 className="page-title">Odds</h1><p className="section-note">No computed data yet.</p></div>;
  const all = d.lottery[0];
  /* launchpads only: the PumpSwap sample is not shown (7 December 2026); "after graduation" rows come from graduations */
  const rows = d.lottery.filter((l) => l.launchpads.length === 1 && l.priced > 0 && l.launchpads[0] !== "pumpswap");
  const r10 = all.reached.find((r) => r.multiple === 10)!, r100 = all.reached.find((r) => r.multiple === 100)!;
  const pump = d.lottery.find((l) => l.launchpads[0] === "pump-fun" && l.launchpads.length === 1);
  /* the rarest level that any measured new token reached: its card is violet (Design) */
  const rarest = [...all.reached].reverse().find((r) => r.k > 0)?.multiple;
  /* the best case ("at best about 1 in X") is not visible text any more (12 December 2026): it is in leadInfo */
  const ladderLead = `${r10.k >= LOTTERY_RULE.minHitsForPoint ? `Weighted by launches, 1 in ${n(r10.oneIn!)} new tokens reached 10× their price at minutes 5–15 (${n(r10.k)} of ${n(r10.n)} measured)` : r10.k ? `${n(r10.k)} of ${n(r10.n)} measured new tokens reached 10× their price at minutes 5–15` : `None of ${n(r10.n)} measured new tokens reached 10×`}${r100.k >= LOTTERY_RULE.minHitsForPoint ? `; 1 in ${n(r100.oneIn!)} reached 100×.` : r100.k ? `; ${r100.k} reached 100×.` : `; none reached 100×.`}`;
  const ladderInfo = `10×: ${lotteryTip(r10, true)} 100×: ${lotteryTip(r100, true)}`;
  const dgOf = (lp: string | null) => d.doublesAtGraduation?.find((x) => (lp === null ? x.launchpads.length > 1 : x.launchpads.length === 1 && x.launchpads[0] === lp));
  const dg = dgOf("pump-fun"), dgAll = dgOf(null), dgDbc = dgOf("meteora-dbc");
  const dbcLiq = d.newPoolLiquidity?.["meteora-dbc"];
  /* explanations live in the questions at the foot (5 December 2026); every number in them comes from the cache */
  const faq = [
    { q: "How are the odds measured?", a: <p>{`For every sampled new token we take its price in minutes 5–15 after launch (volume-weighted) and the highest price that later held for two consecutive traded minutes on the same pool. For a token that graduates later, only peaks before its graduation count; the “after graduation” rows show the rest, against the first price on the new pool. "1 in N reached 10×" means one in N tokens got to ten times that minute 5–15 price.${all.mixedEntry ? ` ${n(all.mixedEntry)} tokens graduated during minutes 4–15, so their entry price mixes two pools, and are left out.` : ""} ${n(all.measured)} tokens still traded in that window; ${n(all.noBaseline)} of ${n(all.priced)} with prices did not and are left out${pump ? ` (${n(pump.noBaseline)} of ${n(pump.priced)} on pump.fun)` : ""}. Prices are recorded from 2 Dec 2026.`}</p> },
    { q: "Why is there sometimes no “1 in N”?", a: <p>{`With fewer than ${LOTTERY_RULE.minHitsForPoint} tokens at a level, one token would decide the number. Then we show only the count ("k of n"), and the "i" gives the best case the data allow ("even in the most optimistic reading, no better than about 1 in X", the end of the 95% interval). "None of n" means no sampled token got there.`}</p> },
    { q: "Why are the intervals so wide?", a: <p>{`"All launches" is weighted by how many tokens each launchpad launches, so pump.fun counts as much as it launches. Weighting makes the sample act smaller: ${n(all.measured)} tokens act like ${all.nEff ? n(all.nEff) : "fewer"}, which widens the 95% Wilson interval. Single-launchpad rows are not weighted.`}</p> },
    { q: "What counts as the peak?", a: <p>{`The highest price that held for two consecutive traded minutes, the first with at least ${LOTTERY_RULE.minMinuteUsd} of volume. A one-minute spike when a pool is drained is not a price anyone could sell at, so it does not count.`}</p> },
    { q: "Why is PumpSwap not shown as its own row?", a: <p>Most new PumpSwap pools in our sample are not graduated pump.fun tokens: other tokens open pools there too. So the sample of new PumpSwap pools is not a cohort of graduates, and it is not shown. The “after graduation” rows come directly from the tokens we follow: each graduate, priced from its first price on the pool it moved to.</p> },
    { q: "Do launch traits predict survival?", a: <p>{`No. Traits read from CoinGecko Token Info near launch go with survival, they do not cause it. pump.fun is shown alone (${n(d.traits.eligible)} tokens whose Token Info was read within 24 h of launch, each followed for at least 24 h, ${(d.traits.overall.pct ?? 0).toFixed(1)}% ever alive on average) because a mix of launchpads differs in how curves hold supply.`}</p> },
    /* the whole GT Score text (13 December 2026, Matej): the tooltip on the tab keeps one or two sentences */
    { q: "What is the GT Score?", a: <p>{GT_SCORE_TEXT}</p> },
    { q: "How are the best and worst band chosen?", a: <p>{`Each trait has fixed bands. A band is shown only with at least ${TRAIT_RULE.minBand} tokens; of those, the one with the highest share alive is the best and the one with the lowest the worst (a middle band is named under them). The “× gap” is the best share divided by the worst, shown only when both bands have at least ${TRAIT_RULE.minBestAlive} tokens alive: with fewer, one token decides the ratio. When only the lower band has fewer, the card gives the counts (“few alive in the lower band” or “none alive in the lower band”); otherwise it says “no clear difference yet”. A trait where almost every token sits in one band cannot separate survivors and is described in one sentence. “Alive 24 h” uses the same bands and opens once a trait has ${TRAIT_RULE.minBestAlive} tokens alive at 24 h in its better band.`}</p> },
    ...(dg && dgAll && dgAll.doubled ? [{ q: "What happens to the price at graduation?", a: <p>{`On pump.fun, bots usually complete the bonding curve in its last seconds: a burst of real buys can double the price within one second (Warren on 2 Dec, checked trade by trade), and the token then moves to PumpSwap. A buyer by hand rarely catches that move. Of the ${n(dg.doubled)} pump.fun tokens that doubled from their entry price when every peak counts, ${n(dg.atGraduation)} did so only at graduation or after it. Across all launchpads it is ${n(dgAll.atGraduation)} of ${n(dgAll.doubled)}${dgDbc && dgDbc.atGraduation ? `, ${n(dgDbc.atGraduation)} of them on Meteora DBC, where the new pool is nearly empty${dbcLiq && dbcLiq.median !== null ? ` (median liquidity ${fmtLiquidity(dbcLiq.median)}, n=${n(dbcLiq.known)} with a known liquidity)` : ""}, so those peaks can rarely be sold` : ""}. The lottery above therefore counts only peaks on the pool of the entry price; the “after graduation” rows show the others.`}</p> }] : []),
    { q: "Why isn't top-10 holder share shown?", a: <p>On pump.fun a new token sits on a bonding curve: the curve itself holds most of the supply until the token graduates, and it counts as one of the top 10 holders. Almost every token therefore starts with its top 10 holding nearly all of the supply, so the share cannot separate tokens that survive from those that do not.</p> },
    { q: "Why is the launch hour shown for pump.fun only?", a: <p>The other launchpads have far fewer tokens per launch hour in our sample, so a test on them would miss all but a large effect. And launchpads launch at different hours, so a pooled chart would show the mix of launchpads, not the effect of the hour.</p> },
    { q: "Where does the data come from?", a: <p>Prices are the CoinGecko on-chain minute candles of each sampled token. The all-launches row covers new launches only and is weighted by launches; single-launchpad rows are plain counts. Launch traits come from CoinGecko Token Info.</p> },
  ];

  return (
    <div className="content dz">
      <header className="page-head">
        <div>
          <h1 className="dz-title">Odds</h1>
          <p className="dz-sub">The real chance a new token pays off, and the launch traits that go with survival.</p>
        </div>
      </header>

      <div className="dz-section-head">
        <h2>Lottery odds</h2><Info text={`The chance that a new token reached 2×, 10×, 100× or 1,000× its price in minutes 5–15 after launch, weighted by launches, counting only peaks on the pool of that price (before graduation); from ${LOTTERY_RULE.minHitsForPoint} tokens a level shows “1 in N”, fewer show the count and the best case. The violet card is the rarest level any token reached.`} />
        <span className="mono">{`n=${n(all.measured)} measured`}</span>
        <Info text={`Why ${n(all.measured)} measured: only tokens that still traded in minutes 5–15 after launch get an entry price, and most new tokens no longer trade by then (${n(all.noBaseline)} of ${n(all.priced)} with prices did not and are left out). ${all.mixedEntry ? `${n(all.mixedEntry)} more graduated during minutes 4–15, so their entry price mixes two pools, and are left out too. ` : "Tokens that graduated during minutes 4–15 are left out too: their entry price mixes two pools. "}${all.nEff ? `Weighted by launches, the ${n(all.measured)} act like ${n(all.nEff)} tokens (effective n), which sets the 95% interval.` : ""}`} />
      </div>

      <div className="dz-panel">
        <div className="dz-kpis" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))" }}>
          {all.reached.map((r) => <Card key={r.multiple} r={r} measured={all.measured} rarest={r.multiple === rarest} />)}
        </div>
        {/* the ladder by launchpad back under the cards (13 December 2026, Matej), as before the tabs */}
        <Ladder rows={[all, ...rows]} lead={ladderLead} leadInfo={ladderInfo} liquidity={d.newPoolLiquidity}
          head={<><h3>Lottery ladder by launchpad</h3><Info text={`Each cell: on top “1 in N” from ${LOTTERY_RULE.minHitsForPoint} tokens that reached that multiple of their price at minutes 5–15, else the count; below, k of n: how many measured tokens (k) of how many (n) got there. Hover a cell for the likely range. Plain cell: none got there. The “1 in N” of All launches is weighted by launches; k of n are plain counts.`} /><span className="mono">{`n=${n(all.measured)}`}</span></>} />
      </div>

      <OddsTabs chasing={d.chasing} chasingLaunches={d.chasingLaunches} traits={d.traits} rows={rows} def={def}
        hours={d.launchHour.filter((h) => h.launchpads.length === 1)} liquidity={d.newPoolLiquidity}
        doubles={dg && dg.doubled ? `Of the ${n(dg.doubled)} pump.fun tokens that doubled from their entry price when every peak counts, ${n(dg.atGraduation)} did so only at graduation or after it.` : null} />
      <Faq title="About Odds" items={faq} />
    </div>
  );
}
