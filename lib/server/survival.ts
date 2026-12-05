import { cached } from "./db";
import { launchpadName } from "../launchpads";
import { BEST_RULE_TEXT, MIN_ALIVE, MIN_LAUNCHPADS, TOO_FEW_LAUNCHPADS, bestOf, observedFor, type Backing } from "../core/best";
import type { Def } from "./overview";

type Point = { hours: number; survival: number; atRisk: number; backing?: Backing };
/* Points, medians and conditional shares are null or left out where fewer than MIN_ALIVE tokens stand behind them
 * (lib/core/best.ts, 4 December 2026): a curve's points end at its last shown hour. */
type Curve = { launchpad: string; pools: number; everAlivePct: number; medianHours: number | null; medianAliveHours: number | null; points: Point[]; afterGraduation?: boolean; observedHours?: number; aliveSoFar?: Record<number, number>; aliveByHour?: Record<number, number>; pairs?: Record<number, Record<number, [number, number]>>; plain?: Record<number, [number, number]> };
export type Bin = { label: string; k: number; share?: number; belowFloor?: boolean; partlyBelowFloor?: boolean; tooFew?: boolean; aliveAtStart?: number };
type KillZone = {
  pools: number; everAlive: number; deathsObserved: number; censoredAlive: number; floorMinutes?: number; observedHours?: number;
  deathQuartilesAmongAlive: Array<number | null>; histogram: Bin[];
  conditional24h: Array<{ x: number; survivalAtX: number | null; atRiskAtX: number; aliveAtX?: number; p24GivenX: number | null; times: number | null }>; p24: number | null; atRisk24: number; alive24?: number;
};
export type SurvivalData = {
  pools: number; launches?: number; curves: Curve[]; all: Curve; days: { first: string; last: string };
  funnel: Array<Record<string, any>>; killZone: { all: KillZone; pumpFun: KillZone; pumpSwap: KillZone };
  pump: { pGraduate: { pct: number; low: number; high: number; graduated: number; eligible: number } };
};

/** The point at h, or null when the curve ends before h (fewer than MIN_ALIVE tokens alive by then). */
export const atHours = (c: Curve, h: number) => c.points.find((p) => p.hours === h && p.atRisk >= MIN_ALIVE) ?? null;
/** Where a curve ends: "observed for 3.5 days so far; the curve stops at 36 h, where fewer than 5 tokens are still alive". */
export const curveEnd = (c: Curve) => {
  const last = c.points.at(-1)?.hours ?? null;
  const seen = c.observedHours !== undefined ? observedFor(c.observedHours) : null;
  return [seen, last !== null && last < 168 ? `the curve stops at ${fmtHours(last)}, after which fewer than ${MIN_ALIVE} tokens are still alive` : null].filter(Boolean).join("; ");
};
export const fmtHours = (h: number | null) => (h === null ? "–" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} d`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);

export async function survival(def: Def) {
  return cached<SurvivalData>(`survival:${def}`);
}

/** Sentence for the curves, from the 24 h and 3 d points. */
export function curvesSentence(d: SurvivalData) {
  const at = (id: string, h: number) => { const c = d.curves.find((x) => x.launchpad === id); return (c && atHours(c, h)) || null; };
  const swap = at("pumpswap", 24), pump = at("pump-fun", 24);
  const parts: string[] = [];
  if (swap && pump && pump.survival > 0) parts.push(`Graduated pump.fun tokens (PumpSwap, clock from graduation) are ${(swap.survival / pump.survival).toFixed(1)}× likelier than fresh pump.fun launches to be alive at 24 h (${pct(swap.survival)} vs ${pct(pump.survival)})`);
  /* launchpads only: PumpSwap's clock starts at graduation */
  /* a launchpad is named only under the best-launchpad rule (lib/core/best.ts) */
  const d3 = d.curves.filter((c) => c.launchpad !== "pumpswap").map((c) => ({ c, p: atHours(c, 72) })).filter((x) => x.p);
  if (!d3.length && d.curves.length) parts.push(`no launchpad has ${MIN_ALIVE} sampled tokens still alive at 3 days yet, so none is named`);
  if (d3.length) {
    const { best, reason } = bestOf(d3, (x) => x.p!.survival, (x) => x.p!.backing);
    if (best) {
      const b = best.p!.backing!;
      parts.push(`after 3 days the best launchpad, ${launchpadName(best.c.launchpad)}, keeps ${pct(best.p!.survival)} alive (1 in ${Math.round(1 / best.p!.survival)}; ${b.alive} tokens alive of ${b.known} observed)`);
    } else if (d3.every((x) => x.p!.survival === 0)) parts.push("after 3 days no sampled token is alive on any launchpad");
    else if (reason === "fewLaunchpads") parts.push(`after 3 days, ${TOO_FEW_LAUNCHPADS} (a best launchpad needs at least ${MIN_LAUNCHPADS} launchpads that pass the rule)`);
    else parts.push(`after 3 days too few tokens are still observed to name a best launchpad (${BEST_RULE_TEXT})`);
  }
  return parts.length ? parts.join("; ") + "." : null;
}

export function killZoneSentence(k: KillZone, def: Def) {
  const median = k.deathQuartilesAmongAlive[1];
  if (median === null || !k.deathsObserved) return null;
  const within1h = k.histogram.slice(0, 3).reduce((s, b) => s + (b.share ?? b.k / k.deathsObserved), 0);
  /* a median needs MIN_ALIVE tokens still alive at that age (null otherwise, see above) */
  return `Half of the new tokens that ever had a real market were dead within ${fmtHours(median)} (median lifetime, Kaplan–Meier: tokens still alive count as alive); ${pct(within1h)} of the deaths came in the first hour (${k.deathsObserved} observed deaths, weighted by launches).` +
    (k.floorMinutes ? ` The ${def} rule needs ${k.floorMinutes} traded minutes before a token counts as alive, so no death before about ${k.floorMinutes} minutes can be seen.` : "");
}

export { pct };
