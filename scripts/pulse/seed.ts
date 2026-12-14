import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * A small first sample for someone running the app from a fresh clone (14 December 2026): the last 24 hours of launches,
 * captured as a daily window but at the backfill sample size (sample.ts BACKFILL_SAMPLE: about 50 pump.fun pools and
 * 10–30 of each other launchpad; a daily window is weighted by the pages it read), their lifetimes, the curves and the
 * pages' cache. Into the local SQLite file unless
 * PULSE_DATABASE_URL is set. The numbers on the pages are then from this small sample, not from the live site's.
 * The daily job (daily.ts) can be run afterwards; it captures from where this left off.
 *
 *   npm run seed
 */
const root = resolve(import.meta.dirname, "../..");
const tsx = resolve(root, "node_modules/tsx/dist/cli.mjs");
const steps: Array<[string, string[]]> = [
  ["scripts/pulse/capture.ts", ["--small"]],
  ["scripts/pulse/graduations.ts", []],
  ["scripts/pulse/lifetimes.ts", []],
  ["scripts/pulse/survival.ts", []],
  ["scripts/pulse/insights.ts", []],
  ["scripts/pulse/market.ts", []],
  ["scripts/pulse/cache.ts", []],
  ["scripts/pulse/logos.ts", []],
];
const started = Date.now();
for (const [script, args] of steps) {
  console.log(`\n=== ${script} ${args.join(" ")}`);
  const r = spawnSync(process.execPath, [tsx, script, ...args], { cwd: root, stdio: "inherit", env: process.env });
  if (r.status !== 0) { console.error(`${script} failed (exit ${r.status}); the steps after it did not run.`); process.exit(1); }
}
console.log(`\nseed done in ${Math.round((Date.now() - started) / 60_000)} min; start the app with npm run dev`);
