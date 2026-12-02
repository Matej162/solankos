import { DAILY_LIMIT, usedToday } from "./budget.ts";
import { etfPanel } from "./etf-panel.ts";
import { openDb } from "./db.ts";
import { definitionFromArgs } from "./definitions.ts";

/**
 * Solana Pulse: what is stored, today's calls, and a first survival table from the backfill's daily activity.
 *
 *   npx tsx scripts/pulse/status.ts [--min-volume 500] [--min-hours 3]
 *
 * "Alive on day N" here (backfill, from hourly candles): volume of at least --min-volume $ and trades in at least
 * --min-hours different hours in the 24 hours of day N after creation. --definition default|strict (definitions.ts) sets the
 * volume threshold; hourly candles show neither trades nor buyers, so active hours stand in for them;
 * the thresholds are parameters so the curves can be compared.
 */
const args = process.argv.slice(2);
const option = (name: string, fallback: number) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const DEFINITION = definitionFromArgs();
const MIN_VOLUME = option("--min-volume", DEFINITION.minVolumeUsd);
const MIN_HOURS = option("--min-hours", 3);
const db = openDb();

console.log(`calls today (UTC): ${usedToday(db)} of ${DAILY_LIMIT}`);
console.log("\nruns:");
for (const run of db.prepare("SELECT job, started_at, finished_at, calls, note FROM runs ORDER BY id DESC LIMIT 6").all() as Array<Record<string, unknown>>) {
  console.log(`  ${run.job} ${run.started_at} → ${run.finished_at ?? "(running or cut short)"} calls=${run.calls ?? "?"} ${run.note ?? ""}`);
}

console.log("\npools by launchpad and capture:");
for (const row of db.prepare(`SELECT launchpad, capture_kind, COUNT(*) n, SUM(info_status = 200) info_ok, SUM(info_status IS NULL) info_pending, MIN(cohort_day) first_day, MAX(cohort_day) last_day,
  ROUND(AVG(gt_score), 1) gt, ROUND(AVG(top10_pct), 1) top10, SUM(mint_authority = 'yes') mint_on, SUM(freeze_authority = 'yes') freeze_on, SUM(curve_completed = 1) graduated
  FROM pools GROUP BY launchpad, capture_kind ORDER BY capture_kind, n DESC`).all() as Array<Record<string, unknown>>) {
  console.log(`  ${String(row.launchpad).padEnd(18)} ${String(row.capture_kind).padEnd(8)} n=${String(row.n).padStart(4)} info ok=${row.info_ok ?? 0} pending=${row.info_pending ?? 0} days ${row.first_day}…${row.last_day} avg GT=${row.gt ?? "-"} top10=${row.top10 ?? "-"}% mint on=${row.mint_on ?? 0} freeze on=${row.freeze_on ?? 0} graduated=${row.graduated ?? 0}`);
}

console.log(`\nsurvival from the backfill (alive on day N: volume ≥ ${MIN_VOLUME} $ and trades in ≥ ${MIN_HOURS} hours that day):`);
const DAYS = [1, 3, 5, 7];
console.log(`  ${"launchpad".padEnd(18)} ${"pools".padStart(6)} ${DAYS.map((day) => `day ${day}`.padStart(9)).join("")}`);
for (const { launchpad } of db.prepare("SELECT DISTINCT launchpad FROM pools WHERE capture_kind = 'backfill' ORDER BY launchpad").all() as Array<{ launchpad: string }>) {
  const cells = DAYS.map((day) => {
    const row = db.prepare(`SELECT COUNT(*) n, SUM(a.volume_usd >= ? AND a.active_hours >= ?) alive FROM pools p JOIN activity a ON a.address = p.address
      WHERE p.launchpad = ? AND p.capture_kind = 'backfill' AND a.day_index = ?`).get(MIN_VOLUME, MIN_HOURS, launchpad, day) as { n: number; alive: number | null };
    return row.n ? `${Math.round(((row.alive ?? 0) / row.n) * 100)}% /${row.n}`.padStart(9) : "-".padStart(9);
  });
  const pools = (db.prepare("SELECT COUNT(*) n FROM pools WHERE launchpad = ? AND capture_kind = 'backfill'").get(launchpad) as { n: number }).n;
  console.log(`  ${launchpad.padEnd(18)} ${String(pools).padStart(6)} ${cells.join("")}`);
}

/* SOL ETF side panel: the latest day and how many values are "not published" (etf-panel.ts). */
const etf = etfPanel(db);
const latest = etf.days.at(-1);
if (latest) {
  const missing = etf.days.flatMap((day) => [day.total.flow, ...Object.values(day.funds).map((fund) => fund.flow)]).filter((cell) => cell.value === null).length;
  const fmt = (value: number | null) => (value === null ? "not published" : `${(value / 1e6).toFixed(1)} M$`);
  const soso = (db.prepare("SELECT calls FROM soso_usage WHERE day = date('now')").get() as { calls?: number } | undefined)?.calls ?? 0;
  console.log(`\nSOL ETF: ${etf.days.length} days ${etf.days[0].date}…${latest.date}, ${etf.tickers.length} funds; ${latest.date} flow ${fmt(latest.total.flow.value)}, net assets ${fmt(latest.total.assets.value)}; flows not published: ${missing}; SoSoValue calls today: ${soso}`);
}
