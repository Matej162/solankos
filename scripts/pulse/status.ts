import { DAILY_LIMIT, usedToday } from "./budget.ts";
import { etfPanel } from "./etf-panel.ts";
import { openDb, utcDay } from "./db.ts";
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
const db = await openDb();

console.log(`calls today (UTC): ${await usedToday(db)} of ${DAILY_LIMIT}`);
console.log("\nruns:");
for (const run of await db.all("SELECT job, started_at, finished_at, calls, note FROM runs ORDER BY id DESC LIMIT 8")) {
  console.log(`  ${run.job} ${run.started_at} → ${run.finished_at ?? "(running or cut short)"} calls=${run.calls ?? "?"} ${run.note ?? ""}`);
}

console.log("\npools by launchpad and capture:");
const flag = (condition: string) => `SUM(CASE WHEN ${condition} THEN 1 ELSE 0 END)`;
const round1 = (value: unknown) => (value === null || value === undefined ? "-" : Number(value).toFixed(1));
for (const row of await db.all(`SELECT launchpad, capture_kind, COUNT(*) AS n, ${flag("info_status = 200")} AS info_ok, ${flag("info_status IS NULL")} AS info_pending,
  MIN(cohort_day) AS first_day, MAX(cohort_day) AS last_day, AVG(gt_score) AS gt, AVG(top10_pct) AS top10, ${flag("mint_authority = 'yes'")} AS mint_on,
  ${flag("freeze_authority = 'yes'")} AS freeze_on, ${flag("curve_completed = 1")} AS graduated
  FROM pools GROUP BY launchpad, capture_kind ORDER BY capture_kind, n DESC`)) {
  console.log(`  ${String(row.launchpad).padEnd(18)} ${String(row.capture_kind).padEnd(8)} n=${String(row.n).padStart(4)} info ok=${row.info_ok ?? 0} pending=${row.info_pending ?? 0} days ${row.first_day}…${row.last_day} avg GT=${round1(row.gt)} top10=${round1(row.top10)}% mint on=${row.mint_on ?? 0} freeze on=${row.freeze_on ?? 0} graduated=${row.graduated ?? 0}`);
}

/* Socials at launch (read only, no call; 8 December 2026): tokens of the daily capture from 7 December 2026 on, when
 * Token Info's links began to be stored. "read" = websites not NULL (a successful read after the columns existed). */
{
  const has = (column: string) => `${column} IS NOT NULL AND ${column} != ''`;
  const site = "websites IS NOT NULL AND websites != '[]'";
  const s = await db.get<Record<string, number | null>>(`SELECT COUNT(*) AS n, ${flag("websites IS NOT NULL")} AS read, ${flag(site)} AS websites, ${flag(has("twitter_handle"))} AS twitter,
    ${flag(has("telegram_handle"))} AS telegram, ${flag(has("discord_url"))} AS discord,
    ${flag(`websites IS NOT NULL AND NOT (${site}) AND NOT (${has("twitter_handle")}) AND NOT (${has("telegram_handle")}) AND NOT (${has("discord_url")})`)} AS none
    FROM pools WHERE capture_kind = 'daily' AND captured_at >= '2026-12-07'`);
  const v = (k: string) => Number(s?.[k] ?? 0);
  console.log(`\nsocials at launch (daily capture from 7 Dec): ${v("n")} tokens, ${v("read")} read · websites ${v("websites")} · twitter ${v("twitter")} · telegram ${v("telegram")} · discord ${v("discord")} · none of them ${v("none")}`);
}

console.log(`\nsurvival from the backfill (alive on day N: volume ≥ ${MIN_VOLUME} $ and trades in ≥ ${MIN_HOURS} hours that day):`);
const DAYS = [1, 3, 5, 7];
console.log(`  ${"launchpad".padEnd(18)} ${"pools".padStart(6)} ${DAYS.map((day) => `day ${day}`.padStart(9)).join("")}`);
for (const { launchpad } of await db.all<{ launchpad: string }>("SELECT DISTINCT launchpad FROM pools WHERE capture_kind = 'backfill' ORDER BY launchpad")) {
  const cells: string[] = [];
  for (const day of DAYS) {
    const row = (await db.get<{ n: number; alive: number | null }>(`SELECT COUNT(*) AS n, ${flag("a.volume_usd >= ? AND a.active_hours >= ?")} AS alive FROM pools p JOIN activity a ON a.address = p.address
      WHERE p.launchpad = ? AND p.capture_kind = 'backfill' AND a.day_index = ?`, [MIN_VOLUME, MIN_HOURS, launchpad, day]))!;
    cells.push(row.n ? `${Math.round(((row.alive ?? 0) / row.n) * 100)}% /${row.n}`.padStart(9) : "-".padStart(9));
  }
  const pools = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM pools WHERE launchpad = ? AND capture_kind = 'backfill'", [launchpad]))!.n;
  console.log(`  ${launchpad.padEnd(18)} ${String(pools).padStart(6)} ${cells.join("")}`);
}

/* SOL ETF side panel: the latest day and how many values are "not published" (etf-panel.ts). */
const etf = await etfPanel(db);
const latest = etf.days.at(-1);
if (latest) {
  const missing = etf.days.flatMap((day) => [day.total.flow, ...Object.values(day.funds).map((fund) => fund.flow)]).filter((cell) => cell.value === null).length;
  const fmt = (value: number | null) => (value === null ? "not published" : `${(value / 1e6).toFixed(1)} M$`);
  const soso = (await db.get<{ calls: number }>("SELECT calls FROM soso_usage WHERE day = ?", [utcDay()]))?.calls ?? 0;
  console.log(`\nSOL ETF: ${etf.days.length} days ${etf.days[0].date}…${latest.date}, ${etf.tickers.length} funds; ${latest.date} flow ${fmt(latest.total.flow.value)}, net assets ${fmt(latest.total.assets.value)}; flows not published: ${missing}; SoSoValue calls today: ${soso}`);
}
await db.close();
