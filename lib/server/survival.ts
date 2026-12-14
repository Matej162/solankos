import { cached } from "./db";
import { launchpadName } from "../launchpads";
import { BEST_RULE_TEXT, MIN_ALIVE, MIN_LAUNCHPADS, TOO_FEW_LAUNCHPADS, bestOf, observedFor, type Backing } from "../core/best";
import type { Def } from "./overview";
import { defLabel } from "@/lib/core/survival-rules";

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
/** A curve for a client component (15 December 2026): without the plain counts and the A → B pairs, which only the
 * server reads; with the hourly grid they would be most of the page. */
export const leanCurve = <C extends Curve>(c: C): Omit<C, "pairs" | "plain" | "aliveByHour"> => { const { pairs: _p, plain: _q, aliveByHour: _a, ...rest } = c; void _p; void _q; void _a; return rest; };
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
  const d = await cached<SurvivalData>(`survival:${def}`);
  /* the PumpSwap sample is not shown (7 December 2026): most new PumpSwap pools are not graduated pump.fun tokens; the
   * filter also keeps a cache written before that out; the sample n is new launches only */
  return d ? { ...d, pools: d.launches ?? d.pools, curves: d.curves.filter((c) => c.launchpad !== "pumpswap"), funnel: d.funnel.filter((r) => r.launchpad !== "pumpswap") } : d;
}

/** Sentence for the curves, from the 24 h and 3 d points. */
/** The sentence over the survival chart at the range's end (12 December 2026: it follows the chosen range, 24 h, 3 d or
 * 7 d; before, always 3 days). */
export function curvesSentence(d: SurvivalData, hours = 72) {
  const parts: string[] = [];
  const at = hours === 24 ? "1 day" : `${hours / 24} days`;
  /* a launchpad is named only under the best-launchpad rule (lib/core/best.ts) */
  const d3 = d.curves.map((c) => ({ c, p: atHours(c, hours) })).filter((x) => x.p);
  if (!d3.length && d.curves.length) parts.push(`no launchpad has ${MIN_ALIVE} sampled tokens still alive at ${at} yet, so none is named`);
  if (d3.length) {
    const { best, reason } = bestOf(d3, (x) => x.p!.survival, (x) => x.p!.backing);
    if (best) {
      const b = best.p!.backing!;
      parts.push(`after ${at} the best launchpad, ${launchpadName(best.c.launchpad)}, keeps ${pct(best.p!.survival)} alive (1 in ${Math.round(1 / best.p!.survival)}; ${b.alive.toLocaleString("en-US")} tokens alive of ${b.known.toLocaleString("en-US")} observed)`);
    } else if (d3.every((x) => x.p!.survival === 0)) parts.push(`after ${at} no sampled token is alive on any launchpad`);
    else if (reason === "fewLaunchpads") parts.push(`after ${at}, ${TOO_FEW_LAUNCHPADS} (a best launchpad needs at least ${MIN_LAUNCHPADS} launchpads that pass the rule)`);
    else parts.push(`after ${at} too few tokens are still observed to name a best launchpad (${BEST_RULE_TEXT})`);
  }
  return parts.length ? parts.join("; ") + "." : null;
}

export function killZoneSentence(k: KillZone, def: Def) {
  const median = k.deathQuartilesAmongAlive[1];
  if (median === null || !k.deathsObserved) return null;
  const within1h = k.histogram.slice(0, 3).reduce((s, b) => s + (b.share ?? b.k / k.deathsObserved), 0);
  /* a median needs MIN_ALIVE tokens still alive at that age (null otherwise, see above) */
  return `Half of the new tokens that ever had a real market were dead within ${fmtHours(median)} (median lifetime, Kaplan–Meier: tokens still alive count as alive); ${pct(within1h)} of the deaths came in the first hour (${k.deathsObserved} observed deaths, weighted by launches).` +
    (k.floorMinutes ? ` The ${defLabel(def)} rule needs ${k.floorMinutes} traded minutes before a token counts as alive, so no death before about ${k.floorMinutes} minutes can be seen.` : "");
}

export { pct };
