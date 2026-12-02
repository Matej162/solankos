import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "./db.ts";
import { DEFINITIONS, type Definition } from "./definitions.ts";
import { ensureLifetimeTables, lifetime, type Lifetime } from "./lifetimes.ts";

/**
 * Survival curves by launchpad from the stored minute candles (lifetimes.ts): Kaplan–Meier, since cohorts are of
 * different ages (a pool created yesterday is censored at about 1 day, not dead). Hourly for day 0, daily after.
 *
 *   npx tsx scripts/pulse/survival.ts        both definitions; the curves also go to out/survival-<definition>.json
 */

export const HOURS = [...Array.from({ length: 25 }, (_, hour) => hour), ...[2, 3, 4, 5, 6, 7].map((day) => day * 24)];

export type Curve = {
  launchpad: string;
  definition: string;
  pools: number;
  everAlivePct: number;
  medianHours: number | null;                   // all pools; null when the curve never falls to 50 %
  medianAliveHours: number | null;              // only pools that were ever alive (most never are)
  points: Array<{ hours: number; survival: number; atRisk: number }>;
};

/** Kaplan–Meier S(t) at each t in `at` (S just after t: a pool that dies exactly at t is dead at t). */
export function kaplanMeier(lives: Lifetime[], at: number[]): Curve["points"] {
  const deaths = [...new Set(lives.filter((l) => !l.censored).map((l) => l.hours))].sort((a, b) => a - b);
  const steps: Array<{ t: number; s: number }> = [];
  let s = 1;
  for (const t of deaths) {
    const atRisk = lives.filter((l) => l.hours >= t).length;
    const died = lives.filter((l) => !l.censored && l.hours === t).length;
    if (atRisk > 0) s *= 1 - died / atRisk;
    steps.push({ t, s });
  }
  return at.map((hours) => ({
    hours,
    survival: steps.filter((step) => step.t <= hours).at(-1)?.s ?? 1,
    atRisk: lives.filter((l) => l.hours > hours || (l.censored && l.hours >= hours)).length,
  }));
}

export function medianHours(lives: Lifetime[]): number | null {
  const deaths = [...new Set(lives.filter((l) => !l.censored).map((l) => l.hours))].sort((a, b) => a - b);
  for (const point of kaplanMeier(lives, deaths)) if (point.survival <= 0.5) return point.hours;
  return null;
}

export function survivalCurves(db: DatabaseSync, definition: Definition): Curve[] {
  ensureLifetimeTables(db);
  const pools = db.prepare(`SELECT p.address, p.launchpad, p.created_at, f.observed_at FROM pools p JOIN lifetime_fetch f ON f.address = p.address`).all() as Array<{ address: string; launchpad: string; created_at: string; observed_at: string }>;
  const minutesOf = db.prepare("SELECT t, volume FROM ohlcv_minutes WHERE address = ?");
  const byLaunchpad = new Map<string, Lifetime[]>();
  for (const pool of pools) {
    const life = lifetime(minutesOf.all(pool.address) as Array<{ t: number; volume: number }>, Date.parse(pool.created_at) / 1000, Date.parse(pool.observed_at) / 1000, definition);
    if (!byLaunchpad.has(pool.launchpad)) byLaunchpad.set(pool.launchpad, []);
    byLaunchpad.get(pool.launchpad)!.push(life);
  }
  return [...byLaunchpad.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([launchpad, lives]) => ({
      launchpad,
      definition: definition.name,
      pools: lives.length,
      everAlivePct: (lives.filter((l) => l.everAlive).length / lives.length) * 100,
      medianHours: medianHours(lives),
      medianAliveHours: medianHours(lives.filter((l) => l.everAlive)),
      points: kaplanMeier(lives, HOURS),
    }));
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/survival.ts")) {
  const db = openDb();
  const out = resolve(import.meta.dirname, "../../out");
  mkdirSync(out, { recursive: true });
  const fmtHours = (h: number | null) => (h === null ? "> obs" : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);
  for (const definition of Object.values(DEFINITIONS)) {
    const curves = survivalCurves(db, definition);
    writeFileSync(resolve(out, `survival-${definition.name}.json`), JSON.stringify(curves, null, 2));
    console.log(`\n${definition.name}: ≥ ${definition.minVolumeUsd} $ and ≥ ${definition.minTrades} active minutes in a 24 h window (buyers not visible in OHLCV)`);
    console.log(`  ${"launchpad".padEnd(18)}${"pools".padStart(6)}${"ever".padStart(7)}${"median".padStart(9)}${"med. alive".padStart(12)}${["1 h", "6 h", "24 h", "3 d", "7 d"].map((x) => x.padStart(13)).join("")}`);
    for (const curve of curves) {
      const cells = [1, 6, 24, 72, 168].map((hours) => {
        const point = curve.points.find((p) => p.hours === hours)!;
        return (point.atRisk === 0 && point.survival > 0 ? "-" : `${(point.survival * 100).toFixed(1)}% /${point.atRisk}`).padStart(13);
      });
      console.log(`  ${curve.launchpad.padEnd(18)}${String(curve.pools).padStart(6)}${`${curve.everAlivePct.toFixed(1)}%`.padStart(7)}${fmtHours(curve.medianHours).padStart(9)}${(curve.everAlivePct === 0 ? "-" : fmtHours(curve.medianAliveHours)).padStart(12)}${cells.join("")}`);
    }
  }
  db.close();
}
