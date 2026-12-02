import { cached } from "./db";
import { launchpadName } from "../launchpads";
import type { Def } from "./overview";

type Point = { hours: number; survival: number; atRisk: number };
type Curve = { launchpad: string; pools: number; everAlivePct: number; medianHours: number | null; medianAliveHours: number | null; points: Point[] };
type KillZone = {
  pools: number; everAlive: number; deathsObserved: number; censoredAlive: number;
  deathQuartilesAmongAlive: Array<number | null>; histogram: Array<{ label: string; k: number }>;
  conditional24h: Array<{ x: number; survivalAtX: number; atRiskAtX: number; p24GivenX: number; times: number }>; p24: number; atRisk24: number;
};
export type SurvivalData = {
  pools: number; curves: Curve[]; all: Curve; days: { first: string; last: string };
  funnel: Array<Record<string, any>>; killZone: { all: KillZone; pumpFun: KillZone; pumpSwap: KillZone };
  pump: { pGraduate: { pct: number; low: number; high: number; graduated: number; eligible: number } };
};

export const atHours = (c: Curve, h: number) => c.points.find((p) => p.hours === h) ?? null;
export const fmtHours = (h: number | null) => (h === null ? "–" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} d`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);

export async function survival(def: Def) {
  return cached<SurvivalData>(`survival:${def}`);
}

/** Sentence for the curves, from the 24 h and 3 d points. */
export function curvesSentence(d: SurvivalData) {
  const at = (id: string, h: number) => { const c = d.curves.find((x) => x.launchpad === id); const p = c && atHours(c, h); return p && (p.atRisk > 0 || p.survival === 0) ? p : null; };
  const swap = at("pumpswap", 24), pump = at("pump-fun", 24);
  const parts: string[] = [];
  if (swap && pump && pump.survival > 0) parts.push(`Graduated pump.fun tokens (PumpSwap) are ${(swap.survival / pump.survival).toFixed(1)}× likelier than fresh pump.fun launches to be alive at 24 h (${pct(swap.survival)} vs ${pct(pump.survival)})`);
  const d3 = d.curves.map((c) => ({ c, p: atHours(c, 72) })).filter((x) => x.p && (x.p.atRisk > 0 || x.p.survival === 0));
  if (d3.length) {
    const best = d3.reduce((a, b) => (b.p!.survival > a.p!.survival ? b : a));
    parts.push(best.p!.survival > 0 ? `after 3 days the best launchpad, ${launchpadName(best.c.launchpad)}, keeps ${pct(best.p!.survival)} alive (1 in ${Math.round(1 / best.p!.survival)})` : "after 3 days no sampled token is alive on any launchpad");
  }
  return parts.length ? parts.join("; ") + "." : null;
}

export function killZoneSentence(k: KillZone, def: Def) {
  const median = k.deathQuartilesAmongAlive[1];
  if (median === null || !k.deathsObserved) return null;
  const within1h = k.histogram.slice(0, 3).reduce((s, b) => s + b.k, 0) / k.deathsObserved;
  return `Of tokens that ever had a real market and then died, half were dead within ${fmtHours(median)} and ${pct(within1h)} within the first hour (${k.deathsObserved} observed deaths).` +
    (def === "strict" ? " Under the strict definition a token needs at least 25 traded minutes to count as alive, so no death can be timed before about 25 minutes." : "");
}

export { pct };
