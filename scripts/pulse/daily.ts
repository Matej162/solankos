import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { openDb } from "./db.ts";

/**
 * Solana Pulse: the daily job, for Task Scheduler (or a cloud runner later). In order:
 *
 *   1. refresh     every tracked pool, 30 a call (cheap, and the most time-sensitive)
 *   2. catch-up    the days missed since the last daily capture, while the index still holds them (about 6 days): a
 *                  computer that was off for two days loses no cohort
 *   3. capture     the last 24 hours
 *   4. graduated   OHLCV of the pools graduated tokens moved to, for the rebuilt days
 *   5. lifetimes   minute OHLCV of new pools and of pools still trading at the last read (time of death)
 *   6. survival    Kaplan–Meier curves by launchpad, default and strict definition
 *   7. etf         SOL ETF flows and net assets from SoSoValue (side panel, about 11 calls; the last 30 days each run,
 *                  so missed days fill themselves)
 *   8. status      a summary into the log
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

function step(script: string, args: string[] = []) {
  const started = new Date().toISOString();
  const result = spawnSync(process.execPath, [tsx, script, ...args], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  appendFileSync(log, `\n=== ${script} ${args.join(" ")} ${started} → exit ${result.status}\n${result.stdout ?? ""}${result.stderr ?? ""}`);
  console.log(`${script} ${args.join(" ")}: exit ${result.status}`);
}

/* Hours since the last daily capture (or catch-up) started; more than 30 means at least one day was missed. */
const db = openDb();
const last = db.prepare("SELECT MAX(started_at) at FROM runs WHERE job IN ('capture', 'capture-catchup') AND (note IS NULL OR note LIKE 'window%') AND finished_at IS NOT NULL").get() as { at: string | null };
db.close();
const gapHours = last.at ? (Date.now() - Date.parse(last.at)) / 3_600_000 : 0;

step("scripts/pulse/refresh.ts");
if (gapHours > 30) {
  /* Each missed 24-hour window, newest first, up to 6 days back: older pools are already leaving the index. */
  const missedUntil = Math.min(Math.floor(gapHours), 6 * 24);
  for (let from = 24; from < missedUntil; from += 24) step("scripts/pulse/capture.ts", ["--window", `${from},${Math.min(from + 24, missedUntil)}`]);
}
step("scripts/pulse/capture.ts");
step("scripts/pulse/graduated.ts");
step("scripts/pulse/lifetimes.ts", ["--reserve", "0"]);
step("scripts/pulse/survival.ts");
step("scripts/pulse/etf.ts");
step("scripts/pulse/status.ts");
