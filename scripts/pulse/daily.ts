import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { openDb } from "./db.ts";
import { limitFromQuota } from "./budget.ts";

/**
 * Solana Pulse: the daily job, for Task Scheduler (or a cloud runner later). In order:
 *
 *   1. refresh     every tracked pool, 30 a call (cheap, and the most time-sensitive)
 *   2. catch-up    the days missed since the last daily capture, while the index still holds them (about 6 days): a
 *                  computer that was off for two days loses no cohort
 *   3. capture     the last 24 hours
 *   4. graduated   OHLCV of the pools graduated tokens moved to, for the rebuilt days
 *   5. graduations the pool each newly graduated token moved to (DEX, time of graduation), 30 a call
 *   6. lifetimes   minute OHLCV of new pools and of pools still trading at the last read (time of death)
 *   7. survival    Kaplan–Meier curves by launchpad, default and strict definition
 *   8. insights    never alive, graduation, pump.fun → PumpSwap (out/insights.json)
 *   9. etf         SOL ETF flows and net assets from SoSoValue (side panel, about 11 calls; the last 30 days each run,
 *                  so missed days fill themselves)
 *  10. market      Solana categories, USDC/USDT supply on Solana, SOL market cap (2 calls; history starts 2 December 2026)
 *  11. status      a summary into the log
 *
 * Each step's output goes to data/logs/<day>.log. A step that fails or meets the call budget does not stop the next.
 *
 *   npx tsx scripts/pulse/daily.ts
 */
const root = resolve(import.meta.dirname, "../..");
const logs = resolve(root, "data/logs");
mkdirSync(logs, { recursive: true });
const log = resolve(logs, `${new Date().toISOString().slice(0, 10)}.log`);
const tsx = resolve(root, "node_modules/tsx/dist/cli.mjs");

/* Today's call limit for every step, from the month's remaining quota (budget.ts). PULSE_DAILY_CALL_LIMIT set by hand
 * (environment) wins. */
if (!process.env.PULSE_DAILY_CALL_LIMIT) {
  const quota = await limitFromQuota();
  process.env.PULSE_DAILY_CALL_LIMIT = String(quota.limit);
  appendFileSync(log, `
=== quota ${new Date().toISOString()}
${quota.note}
`);
  console.log(quota.note);
}

const failed: string[] = [];
function step(script: string, args: string[] = []) {
  const started = new Date().toISOString();
  const result = spawnSync(process.execPath, [tsx, script, ...args], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: process.env });
  const output = `\n=== ${script} ${args.join(" ")} ${started} → exit ${result.status}\n${result.stdout ?? ""}${result.stderr ?? ""}`;
  appendFileSync(log, output);
  /* In GitHub Actions the step output goes to the job log too (the scripts never print keys). */
  console.log(process.env.GITHUB_ACTIONS ? output : `${script} ${args.join(" ")}: exit ${result.status}`);
  if (result.status !== 0) failed.push(`${script} ${args.join(" ")}`.trim());
}

/* Hours since the last daily capture (or catch-up) started; more than 30 means at least one day was missed. A capture
 * that started less than 20 hours ago (a second run the same day, by hand, or the computer and the cloud on the same
 * database) is not repeated: the day's sample would be doubled. */
const db = await openDb();
const last = await db.get<{ at: string | null }>("SELECT MAX(started_at) AS at FROM runs WHERE job IN ('capture', 'capture-catchup') AND (note IS NULL OR note LIKE 'window%') AND finished_at IS NOT NULL");
await db.close();
const gapHours = last?.at ? (Date.now() - Date.parse(last.at)) / 3_600_000 : 0;
const captureDue = !last?.at || gapHours >= 20;

step("scripts/pulse/refresh.ts");
if (gapHours > 30) {
  /* Each missed 24-hour window, newest first, up to 6 days back: older pools are already leaving the index. */
  const missedUntil = Math.min(Math.floor(gapHours), 6 * 24);
  for (let from = 24; from < missedUntil; from += 24) step("scripts/pulse/capture.ts", ["--window", `${from},${Math.min(from + 24, missedUntil)}`]);
}
if (captureDue) step("scripts/pulse/capture.ts");
else console.log(`capture skipped: the last one started ${gapHours.toFixed(1)} h ago`);
step("scripts/pulse/graduated.ts");
step("scripts/pulse/graduations.ts");
step("scripts/pulse/lifetimes.ts", ["--reserve", "0"]);
step("scripts/pulse/survival.ts");
step("scripts/pulse/insights.ts");
step("scripts/pulse/etf.ts");
step("scripts/pulse/market.ts");
/* One-off: the reconstructed meme coin history (about 51 calls), only while the database has none. */
{
  const check = await openDb();
  const row = await check.get<{ n: number }>("SELECT COUNT(*) AS n FROM market_snapshots WHERE reconstructed = 1");
  await check.close();
  if (!row?.n) step("scripts/pulse/meme-history.ts");
}
step("scripts/pulse/cache.ts");
step("scripts/pulse/status.ts");
if (failed.length) {
  console.log(`failed steps: ${failed.join(", ")}`);
  process.exitCode = 1;
}
