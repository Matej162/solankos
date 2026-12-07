import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { finishRun, openDb, startRun } from "./db.ts";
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
 *  11. cache       workspace_cache for the app
 *  12. logos       Token Info logos of the sampled tokens the pages show and lack one (at most 10 calls)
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

/* Hours since the last daily capture (or catch-up) started; more than 25 means hours were missed (5 December 2026: was 30,
 * which left 3 Dec 21:00 – 4 Dec 01:00 unsampled when GitHub delivered the schedule 6.7 h late). A capture
 * that started less than 20 hours ago (a second run the same day, by hand, or the computer and the cloud on the same
 * database) is not repeated: the day's sample would be doubled. A capture still going counts too when it started less
 * than 6 hours ago (another writer on the same database); an older unfinished one was cut off and does not count. */
const db = await openDb();
const last = await db.get<{ at: string | null }>(
  "SELECT MAX(started_at) AS at FROM runs WHERE job IN ('capture', 'capture-catchup') AND (note IS NULL OR note LIKE 'window%') AND (finished_at IS NOT NULL OR started_at >= ?)",
  [ago(6)],
);
const gapHours = last?.at ? (Date.now() - Date.parse(last.at)) / HOUR : 0;
const captureDue = !last?.at || gapHours >= 20;

/* A second run (the fallback cron, or GitHub delivering a schedule hours late) does nothing when another daily run is
 * still going (started less than 6 hours ago; the job's limit is 5 hours), or when the capture is not due and a daily
 * run without failed steps finished less than 20 hours ago: no second refresh, no calls spent. Never while the capture
 * is due (4 December 2026: a run at 09:42 UTC must not stop the evening's capture). */
const recent = await db.get<{ done: string | null; going: string | null }>(
  "SELECT MAX(CASE WHEN finished_at IS NOT NULL AND note IS NULL AND started_at >= ? THEN started_at END) AS done, MAX(CASE WHEN finished_at IS NULL AND started_at >= ? THEN started_at END) AS going FROM runs WHERE job = 'daily'",
  [ago(20), ago(6)],
);
/* The scheduled fallback (21:13 UTC, 6 December 2026; Vercel Cron starts the main run): it runs only when the last
 * capture started FALLBACK_HOURS ago or more, i.e. Vercel's run did not capture that day; otherwise it ends at once. */
const FALLBACK_HOURS = 22;
const fallbackIdle = Boolean(process.env.PULSE_SCHEDULE) && last?.at !== null && last?.at !== undefined && gapHours < FALLBACK_HOURS;
if (recent?.going || (recent?.done && !captureDue) || fallbackIdle) {
  const why = recent?.going ? `a daily run started at ${recent.going} is still going`
    : fallbackIdle ? `scheduled fallback: the last capture started ${gapHours.toFixed(1)} h ago (runs from ${FALLBACK_HOURS} h)`
    : `a daily run started at ${recent!.done} finished without failed steps and the last capture started ${gapHours.toFixed(1)} h ago`;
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

step("scripts/pulse/refresh.ts");
if (gapHours > 25) {
  /* Each missed window of up to 24 hours (whole hours; the last one may be shorter), newest first, up to 6 days back:
   * older pools are already leaving the index. */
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
/* Logos of the sampled tokens the pages show and lack one (at most 10 Token Info calls; 7 December 2026) */
step("scripts/pulse/logos.ts");
step("scripts/pulse/status.ts");
/* Neon storage alert (6 December 2026: 120.5 MB, free plan 1 GB) */
const SIZE_ALERT_MB = 700;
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
    /* Over SIZE_ALERT_MB (free plan 1 GB; Matej then moves to the paid plan): a warning in the job and a red run, so
     * GitHub e-mails it. The run's own row stays "no failed steps", so the fallback does not run again because of it. */
    if (mb > SIZE_ALERT_MB) {
      console.log(`::warning::database size ${mb.toFixed(1)} MB is over ${SIZE_ALERT_MB} MB (Neon free plan 1 GB)`);
      sizeAlert = true;
    }
  } catch (error) {
    console.log(`database size not read: ${(error as Error).message}`);
  }
  await finishRun(end, dailyRun, null, failed.length ? `failed: ${failed.join(", ")}`.slice(0, 500) : null);
  await end.close();
}
if (failed.length) {
  console.log(`failed steps: ${failed.join(", ")}`);
  process.exitCode = 1;
}
if (sizeAlert) {
  console.log(`database over ${SIZE_ALERT_MB} MB: the run is marked red on purpose (data were written)`);
  process.exitCode = 1;
}
