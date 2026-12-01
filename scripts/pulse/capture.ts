import { randomInt } from "node:crypto";
import { callCount, cg } from "../cg.ts";
import { BudgetExhausted, DAILY_LIMIT, meter, usedToday } from "./budget.ts";
import { openDb, utcDay } from "./db.ts";

/**
 * Solana Pulse: capture a cohort of new Solana pools per launchpad, as a sample, with their token's properties.
 *
 *   npx tsx scripts/pulse/capture.ts                 the last 24 hours (run once a day)
 *   npx tsx scripts/pulse/capture.ts --backfill      days 1-7 before now, once (before the index empties, ~8-14 days)
 *   ... --dry-run                                    plan only: pages and sample sizes, no Token Info or OHLCV
 *
 * Sampling: the megafilter sorted by creation time is a list of every indexed pool of the window in order, 20 a page.
 * The sample takes whole pages spaced evenly through that list from a random start (systematic sampling), so it covers
 * the whole day and every pool has the same chance, active or not. The number of pages is found from the first page's
 * time span and checked at the end of the list.
 */

const DAILY_SAMPLE: Record<string, number> = {
  "pump-fun": 400,
  pumpswap: 250,
  "letsbonk-fun": 100,
  "raydium-launchlab": 100,
  "meteora-dbc": 100,
  "bags-fm": 100,
  heaven: 100,
  moonit: 100,
  "boop-fun": 100,
};
const BACKFILL_SAMPLE: Record<string, number> = { "pump-fun": 50, pumpswap: 30, "letsbonk-fun": 10, "raydium-launchlab": 10, "meteora-dbc": 10, "bags-fm": 10, heaven: 10, moonit: 10, "boop-fun": 10 };

const args = process.argv.slice(2);
const backfill = args.includes("--backfill");
const dryRun = args.includes("--dry-run");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
/* A missed day, made up later (daily.ts): "--window 24,48" is the day before the last 24 hours, sampled like a daily capture. */
const customWindow = args.includes("--window") ? args[args.indexOf("--window") + 1].split(",").map(Number) : null;
const captureKind = backfill ? "backfill" : customWindow ? "catchup" : "daily";

type Pool = {
  attributes: { address: string; name: string; pool_created_at: string; reserve_in_usd: string | null; fdv_usd: string | null };
  relationships: { base_token: { data: { id: string } }; dex: { data: { id: string } } };
};

const db = openDb();
const left = meter(db, 0);
const runId = Number(db.prepare("INSERT INTO runs (job, started_at, note) VALUES (?, ?, ?)").run(`capture-${captureKind}`.replace("capture-daily", "capture"), new Date().toISOString(), dryRun ? "dry-run" : customWindow ? `window ${customWindow.join("-")}h` : null).lastInsertRowid);

async function page(dex: string, hourMin: number, hourMax: number, number: number, cache: Map<number, Pool[]>): Promise<Pool[]> {
  if (cache.has(number)) return cache.get(number)!;
  const result = await cg("/onchain/pools/megafilter", { networks: "solana", dexes: dex, pool_created_hour_min: hourMin, pool_created_hour_max: hourMax, sort: "pool_created_at_desc", page: number });
  if (result.status !== 200) throw new Error(`megafilter ${dex} page ${number}: ${result.status} ${JSON.stringify(result.body).slice(0, 160)}`);
  const rows = ((result.body as { data?: Pool[] }).data ?? []);
  cache.set(number, rows);
  return rows;
}

/** The last page with pools: a guess from page 1's time span, then a search around it (a few calls). */
async function lastPage(dex: string, hourMin: number, hourMax: number, cache: Map<number, Pool[]>): Promise<number> {
  const first = await page(dex, hourMin, hourMax, 1, cache);
  if (first.length < 20) return first.length ? 1 : 0;
  const times = first.map((pool) => Date.parse(pool.attributes.pool_created_at));
  const spanMs = Math.max(60_000, Math.max(...times) - Math.min(...times));
  let guess = Math.max(2, Math.ceil((((hourMax - hourMin) * 3_600_000) / spanMs) * 1.05));
  let low = 1;
  let high = 0;
  /* Up from the guess until a page is not full, then bisect between the last full page and the first short one. */
  for (let step = 0; step < 6 && !high; step++) {
    const rows = await page(dex, hourMin, hourMax, guess, cache);
    if (rows.length === 20) {
      low = guess;
      guess *= 2;
    } else high = guess;
  }
  if (!high) return low;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    const rows = await page(dex, hourMin, hourMax, middle, cache);
    if (rows.length === 20) low = middle;
    else high = middle;
  }
  return (await page(dex, hourMin, hourMax, high, cache)).length ? high : low;
}

const insertPool = db.prepare(`INSERT OR IGNORE INTO pools (address, token_address, launchpad, name, created_at, cohort_day, captured_at, capture_kind, age_hours_at_capture, sample_page, sample_pages_total, initial_reserve_usd, initial_fdv_usd)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const updateInfo = db.prepare(`UPDATE pools SET info_status = ?, gt_score = ?, gt_details = ?, mint_authority = ?, freeze_authority = ?, top10_pct = ?, holders_count = ?, dev_holding_pct = ?, has_developer = ?,
  curve_pct = ?, curve_completed = ?, migrated_pool = ?, is_nsfw = ?, categories = ? WHERE address = ?`);
const upsertActivity = db.prepare(`INSERT INTO activity (address, day_index, volume_usd, active_hours, fetched_at) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(address, day_index) DO UPDATE SET volume_usd = excluded.volume_usd, active_hours = excluded.active_hours, fetched_at = excluded.fetched_at`);
const needsInfo = db.prepare("SELECT address, token_address, created_at, capture_kind FROM pools WHERE info_status IS NULL AND launchpad = ? AND cohort_day = ?");

const num = (value: unknown) => (value == null || value === "" ? null : Number(value));

async function readInfo(pool: { address: string; token_address: string }) {
  const result = await cg(`/onchain/networks/solana/tokens/${pool.token_address}/info`);
  const a = ((result.body as { data?: { attributes?: Record<string, any> } }).data?.attributes ?? {}) as Record<string, any>;
  const launch = a.launchpad_details ?? null;
  updateInfo.run(
    result.status, num(a.gt_score), a.gt_score_details ? JSON.stringify(a.gt_score_details) : null, a.mint_authority ?? null, a.freeze_authority ?? null,
    num(a.holders?.distribution_percentage?.top_10), num(a.holders?.count), num(a.developer_holding_percentage), a.developer_address ? 1 : 0,
    num(launch?.graduation_percentage), launch ? (launch.completed ? 1 : 0) : null, launch?.migrated_destination_pool_address ?? null, a.is_nsfw ? 1 : 0,
    Array.isArray(a.categories) ? a.categories.join("|") : null, pool.address
  );
}

/** Backfill only: the days since creation, rebuilt from hourly candles (one call; a candle exists only for an hour with trades). */
async function readActivity(pool: { address: string; created_at: string }) {
  const result = await cg(`/onchain/networks/solana/pools/${pool.address}/ohlcv/hour`, { limit: 1000, currency: "usd" });
  const candles = ((result.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
  const created = Date.parse(pool.created_at) / 1000;
  const days = new Map<number, { volume: number; hours: number }>();
  for (const [time, , , , , volume] of candles) {
    const index = Math.floor((time + 3_600 - created) / 86_400);
    if (index < 0) continue;
    const day = days.get(index) ?? { volume: 0, hours: 0 };
    day.volume += volume ?? 0;
    if ((volume ?? 0) > 0) day.hours += 1;
    days.set(index, day);
  }
  const now = new Date().toISOString();
  const lastIndex = Math.floor((Date.now() / 1000 - created) / 86_400);
  for (let index = 0; index <= lastIndex; index++) {
    const day = days.get(index) ?? { volume: 0, hours: 0 };
    upsertActivity.run(pool.address, index, day.volume, day.hours, now);
  }
}

const windows = backfill
  ? [1, 2, 3, 4, 5, 6, 7].map((day) => ({ hourMin: 24 * day, hourMax: 24 * (day + 1) }))
  : customWindow
    ? [{ hourMin: customWindow[0], hourMax: customWindow[1] }]
    : [{ hourMin: 0, hourMax: 24 }];
const sample = backfill ? BACKFILL_SAMPLE : DAILY_SAMPLE;
const summary: string[] = [];

try {
  for (const window of windows) {
    for (const [dex, wanted] of Object.entries(sample)) {
      if (only && !only.includes(dex)) continue;
      const cache = new Map<number, Pool[]>();
      const pages = await lastPage(dex, window.hourMin, window.hourMax, cache);
      const pagesWanted = Math.min(pages, Math.ceil(wanted / 20));
      const step = pages / Math.max(1, pagesWanted);
      const offset = pagesWanted >= pages ? 0 : randomInt(0, Math.max(1, Math.floor(step)));
      const chosen = [...new Set(Array.from({ length: pagesWanted }, (_, index) => Math.min(pages, Math.floor(offset + index * step) + 1)))];
      const cohortDay = utcDay(new Date(Date.now() - ((window.hourMin + window.hourMax) / 2) * 3_600_000));
      let added = 0;
      if (!dryRun) {
        for (const number of chosen) {
          for (const pool of await page(dex, window.hourMin, window.hourMax, number, cache)) {
            const created = pool.attributes.pool_created_at;
            const result = insertPool.run(
              pool.attributes.address, pool.relationships.base_token.data.id.replace(/^solana_/, ""), dex, pool.attributes.name, created, utcDay(new Date(created)),
              new Date().toISOString(), captureKind, (Date.now() - Date.parse(created)) / 3_600_000, number, pages, num(pool.attributes.reserve_in_usd), num(pool.attributes.fdv_usd)
            );
            added += Number(result.changes);
          }
        }
        const pending = needsInfo.all(dex, cohortDay) as Array<{ address: string; token_address: string; created_at: string; capture_kind: string }>;
        /* The days the window spans can straddle two UTC dates: take every pool still without info for this launchpad. */
        const pendingAll = [...pending, ...(needsInfo.all(dex, utcDay(new Date(Date.now() - window.hourMin * 3_600_000))) as typeof pending), ...(needsInfo.all(dex, utcDay(new Date(Date.now() - window.hourMax * 3_600_000))) as typeof pending)];
        const seen = new Set<string>();
        for (const pool of pendingAll) {
          if (seen.has(pool.address)) continue;
          seen.add(pool.address);
          await readInfo(pool);
          if (pool.capture_kind !== "daily") await readActivity(pool);
        }
      }
      const line = `${backfill || customWindow ? `${window.hourMin}-${window.hourMax}h` : "24h"} ${dex.padEnd(18)} pages=${String(pages).padStart(5)} (~${pages * 20} pools) sampled pages=${chosen.length} new pools=${added} · calls today ${usedToday(db)}`;
      summary.push(line);
      console.log(line);
    }
  }
} catch (error) {
  if (error instanceof BudgetExhausted) console.log(`STOPPED: ${error.message}. What was saved stays; the next run carries on.`);
  else throw error;
} finally {
  db.prepare("UPDATE runs SET finished_at = ?, calls = ? WHERE id = ?").run(new Date().toISOString(), callCount(), runId);
  console.log(`\nthis run: ${callCount()} calls · today: ${usedToday(db)} of ${DAILY_LIMIT} · left ${left()}`);
}
