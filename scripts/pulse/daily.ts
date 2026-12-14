import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { finishRun, openDb, startRun } from "./db.ts";
import { limitFromQuota, usedToday } from "./budget.ts";
import { CATCHUP_DAYS, H, planCapture, runSpan, spanText, type Window } from "./windows.ts";

/**
 * Solana Pulse: the daily job, for Task Scheduler (or a cloud runner later). In order:
 *
 *   1. refresh     every tracked pool, 30 a call (cheap, and the most time-sensitive)
 *   2. capture     the window from the end of the covered time to now (windows.ts, 8 December 2026): the daily window
 *                  when that is 24 h ± 1 h, a shorter catch-up window under that, the last 24 h over it
 *   3. graduated   OHLCV of the pools graduated tokens moved to, for the rebuilt days
 *   4. graduations the pool each newly graduated token moved to (DEX, time of graduation), 30 a call
 *   5. lifetimes   minute OHLCV of new pools and of pools still trading at the last read (time of death); before the
 *                  catch-up: when the day's call limit would be reached, lifetimes come first (Matej, 8 December 2026)
 *   6. catch-up    every hole in the covered time (up to 24 h a window, newest first, 6 days back) while the calls left
 *                  are enough for a whole window; otherwise it stays a hole and the next run captures it
 *   7. survival    Kaplan–Meier curves by launchpad, default and strict definition
 *   8. insights    never alive, graduation, pump.fun → PumpSwap (out/insights.json)
 *   9. etf         SOL ETF flows and net assets from SoSoValue (side panel, about 11 calls; the last 30 days each run,
 *                  so missed days fill themselves)
 *  10. market      Solana categories, USDC/USDT supply on Solana, SOL market cap (2 calls; history starts 2 December 2026)
 *  11. cache       workspace_cache for the app
 *  12. logos       Token Info logos of the sampled tokens the pages show and lack one (at most 10 calls for Highlights, 15 for the Token report start page)
 *  13. status      a summary into the log
 *
 * Each step's output goes to data/logs/<day>.log. A step that fails or meets the call budget does not stop the next.
 *
 *   npx tsx scripts/pulse/daily.ts
 *   npx tsx scripts/pulse/daily.ts --cache-only   only step 12 below (cache.ts): recomputes workspace_cache with this code,
 *                                                 no API call, no capture; logged as its own run ('cache-only'), so the
 *                                                 rule that skips a second daily run neither skips nor counts it
 */
const root = resolve(import.meta.dirname, "../..");
const logs = resolve(root, "data/logs");
mkdirSync(logs, { recursive: true });
const log = resolve(logs, `${new Date().toISOString().slice(0, 10)}.log`);
const tsx = resolve(root, "node_modules/tsx/dist/cli.mjs");
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

/* Cache only (4 December 2026): the pages' numbers recomputed from what the database holds, e.g. right after new code
 * is deployed. Runs before the skip rules, which are about captures and calls; cache.ts makes no API call. */
if (process.argv.includes("--cache-only")) {
  const started = new Date().toISOString();
  const db0 = await openDb();
  const run = await startRun(db0, "cache-only");
  await db0.close();
  const result = spawnSync(process.execPath, [tsx, "scripts/pulse/cache.ts"], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: process.env });
  const output = `
=== cache-only: scripts/pulse/cache.ts ${started} → exit ${result.status}
${result.stdout ?? ""}${result.stderr ?? ""}`;
  appendFileSync(log, output);
  console.log(output);
  const db1 = await openDb();
  await finishRun(db1, run, null, result.status === 0 ? null : `failed: exit ${result.status}`);
  await db1.close();
  process.exit(result.status === 0 ? 0 : 1);
}

/* Which windows to capture (windows.ts, 8 December 2026). The covered time: every capture run of the last days that
 * finished, or is still going and started less than 6 hours ago (another writer on the same database; an older
 * unfinished one was cut off). The main run (Vercel Cron at 18:17 UTC, or by hand) always captures; the scheduled
 * fallback (PULSE_SCHEDULE set) only when the covered time ended more than 26 h ago. Before, a capture under 20 h old
 * skipped the run, and GitHub delivering the fallback hours late took Vercel's capture three evenings running. */
const db = await openDb();
const captureRuns = await db.all<{ job: string; started_at: string; note: string | null }>(
  "SELECT job, started_at, note FROM runs WHERE job IN ('capture', 'capture-catchup') AND started_at >= ? AND (finished_at IS NOT NULL OR started_at >= ?)",
  [ago((CATCHUP_DAYS + 2) * 24), ago(6)],
);
const covered = captureRuns.map(runSpan).filter((x) => x !== null);
const plan = planCapture(covered, Date.now(), Boolean(process.env.PULSE_SCHEDULE));

/* A run while another daily run is still going (started less than 6 hours ago; the job's limit is 5 hours) waits for
 * nothing and does nothing; so does the fallback when Vercel's run captured. */
const going = await db.get<{ at: string | null }>("SELECT MAX(started_at) AS at FROM runs WHERE job = 'daily' AND finished_at IS NULL AND started_at >= ?", [ago(6)]);
if (going?.at || plan.skip) {
  const why = going?.at ? `a daily run started at ${going.at} is still going` : plan.skip!;
  appendFileSync(log, `
=== daily skipped ${new Date().toISOString()}: ${why}
`);
  console.log(`daily skipped: ${why}`);
  await db.close();
  process.exit(0);
}
const dailyRun = await startRun(db, "daily");
await db.close(); // not held open for hours of steps (a remote database drops idle connections)
if (process.env.PULSE_SCHEDULE) console.log(`schedule: ${process.env.PULSE_SCHEDULE}`);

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

/* Calls kept after lifetimes for the market step (2) and logos (at most 10 + 15). */
const AFTER_LIFETIMES_RESERVE = 30;
/* Calls one catch-up window needs at most: Token Info for each sampled pool (about 3,200 at the daily sample) plus the
 * page search. The 4 h window of 8 December 2026 took 5,145 with hourly candles for each pool too, which a window in
 * absolute time no longer reads (capture.ts). */
const CATCHUP_CALLS = 4_000;

const failed: string[] = [];
/* steps that stopped early on purpose (lifetimes at the day's call limit, exit 3): a warning and a red run */
const warned: string[] = [];
/* steps whose failure is only a warning (13 December 2026, Matej: the SOL ETF step; ETF left the pages, its capture goes
 * on): a ::warning:: and a line in the job summary, the run stays green */
const soft: string[] = [];
function step(script: string, args: string[] = [], warnCode?: number, softFail = false) {
  const started = new Date().toISOString();
  const result = spawnSync(process.execPath, [tsx, script, ...args], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: process.env });
  const output = `\n=== ${script} ${args.join(" ")} ${started} → exit ${result.status}\n${result.stdout ?? ""}${result.stderr ?? ""}`;
  appendFileSync(log, output);
  /* In GitHub Actions the step output goes to the job log too (the scripts never print keys). */
  console.log(process.env.GITHUB_ACTIONS ? output : `${script} ${args.join(" ")}: exit ${result.status}`);
  if (warnCode !== undefined && result.status === warnCode) warned.push(script);
  else if (result.status !== 0 && softFail) soft.push(`${script} (exit ${result.status})`);
  else if (result.status !== 0) failed.push(`${script} ${args.join(" ")}`.trim());
}

const captureWindow = (w: Window) => step("scripts/pulse/capture.ts", ["--span", spanText(w), "--kind", w.kind]);
const hours = (w: Window) => ((w.to - w.from) / H).toFixed(2);
console.log(`covered time ends ${plan.end === null ? "nowhere (no capture yet)" : `${new Date(plan.end).toISOString()} (${plan.gapHours!.toFixed(2)} h ago)`}; holes to catch up: ${plan.catchups.length}`);

step("scripts/pulse/refresh.ts");
if (plan.current) {
  console.log(`capture: ${plan.current.kind} window ${spanText(plan.current)} (${hours(plan.current)} h)`);
  captureWindow(plan.current);
} else console.log(`capture skipped: the covered time ended ${plan.gapHours!.toFixed(2)} h ago (under an hour)`);
step("scripts/pulse/graduated.ts");
step("scripts/pulse/graduations.ts");
/* lifetimes before the catch-up (they come first when the day's limit would be reached); a few calls stay for the
 * market step and logos */
/* 12 December 2026 (Matej): lifetimes stopped by an error exits 1 (a failed step); stopped at the call limit exits 3 */
step("scripts/pulse/lifetimes.ts", ["--reserve", String(AFTER_LIFETIMES_RESERVE)], 3);
/* Catch-up: one hole window at a time while the calls left cover a whole one (a window cut by the limit would leave a
 * part-sampled window behind); what is not captured stays a hole for the next run. */
for (const [i, w] of plan.catchups.entries()) {
  const check = await openDb();
  const left = Number(process.env.PULSE_DAILY_CALL_LIMIT) - (await usedToday(check)) - AFTER_LIFETIMES_RESERVE;
  await check.close();
  if (left < CATCHUP_CALLS) {
    const note = `catch-up deferred: ${plan.catchups.length - i} hole window(s) left, newest ${spanText(w)} (${hours(w)} h); ${left} calls left, a window needs about ${CATCHUP_CALLS}`;
    appendFileSync(log, `
=== ${note}
`);
    console.log(note);
    break;
  }
  console.log(`catch-up: window ${spanText(w)} (${hours(w)} h)`);
  captureWindow(w);
}
step("scripts/pulse/survival.ts");
step("scripts/pulse/insights.ts");
step("scripts/pulse/etf.ts", [], undefined, true);
step("scripts/pulse/market.ts");
/* One-off: the reconstructed meme coin history (about 51 calls), only while the database has none. */
{
  const check = await openDb();
  const row = await check.get<{ n: number }>("SELECT COUNT(*) AS n FROM market_snapshots WHERE reconstructed = 1");
  await check.close();
  if (!row?.n) step("scripts/pulse/meme-history.ts");
}
step("scripts/pulse/cache.ts");
/* Logos of the sampled tokens the pages show and lack one (at most 10 Token Info calls; 7 December 2026) */
step("scripts/pulse/logos.ts");
step("scripts/pulse/status.ts");
/* Neon storage alert (6 December 2026: 120.5 MB, free plan 1 GB). 15 December 2026 (Matej): on the paid Launch plan,
 * no 1 GB limit, so the alert is at 3 GB (364.5 MB on 13 December, about 35 MB a day). */
const SIZE_ALERT_MB = 3000;
let sizeAlert = false;
/* The run's own row: note null = every step passed (a fallback run the same evening then skips) */
{
  const end = await openDb();
  /* Database size in the job log (6 December 2026, the larger sample against the free plan's storage); read only */
  try {
    const size = end.dialect === "sqlite"
      ? await end.get<{ bytes: number }>("SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()")
      : await end.get<{ bytes: number }>("SELECT pg_database_size(current_database()) AS bytes");
    const minutes = await end.get<{ n: number }>("SELECT COUNT(*) AS n FROM ohlcv_minutes");
    const pools = await end.get<{ n: number }>("SELECT COUNT(*) AS n FROM pools");
    const mb = Number(size?.bytes ?? 0) / 1e6;
    console.log(`database size: ${mb.toFixed(1)} MB · ${Number(pools?.n ?? 0)} pools · ${Number(minutes?.n ?? 0)} minute candles`);
    /* Over SIZE_ALERT_MB (Neon Launch plan, 15 December 2026): a warning in the job and a red run, so
     * GitHub e-mails it. The run's own row stays "no failed steps", so the fallback does not run again because of it. */
    if (mb > SIZE_ALERT_MB) {
      console.log(`::warning::database size ${mb.toFixed(1)} MB is over ${SIZE_ALERT_MB} MB (Neon Launch plan)`);
      sizeAlert = true;
    }
  } catch (error) {
    console.log(`database size not read: ${(error as Error).message}`);
  }
  await finishRun(end, dailyRun, null, failed.length ? `failed: ${failed.join(", ")}`.slice(0, 500) : null);
  await end.close();
}
if (warned.length) {
  const text = "lifetimes stopped before the end at the day's call limit; the pools not read stay due for the next run";
  console.log(`::warning::${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**Warning:** ${text}\n`);
  process.exitCode = 1;
}
if (soft.length) {
  const text = `${soft.join(", ")} failed; SOL ETF is no longer on the pages, so the run stays green (the step tries again next run)`;
  console.log(`::warning::${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**Warning:** ${text}\n`);
}
if (failed.length) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**Failed steps:** ${failed.join(", ")}\n`);
  console.log(`failed steps: ${failed.join(", ")}`);
  process.exitCode = 1;
}
if (sizeAlert) {
  console.log(`database over ${SIZE_ALERT_MB} MB: the run is marked red on purpose (data were written)`);
  process.exitCode = 1;
}
