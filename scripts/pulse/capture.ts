import { randomInt } from "node:crypto";
import { callCount, cg } from "../cg.ts";
import { BudgetExhausted, DAILY_LIMIT, meter, usedToday } from "./budget.ts";
import { finishRun, openDb, startRun, utcDay } from "./db.ts";
import { BACKFILL_SAMPLE, dailySampleOn } from "./sample.ts";
import { H, parseSpan, spanNote, spanText, type Span } from "./windows.ts";

/**
 * Solana Pulse: capture a cohort of new Solana pools per launchpad, as a sample, with their token's properties.
 *
 *   npx tsx scripts/pulse/capture.ts                 the last 24 hours (run once a day)
 *   npx tsx scripts/pulse/capture.ts --backfill      days 1-7 before now, once (before the index empties, ~8-14 days)
 *   ... --small                                      the backfill sample sizes (sample.ts) for this window: the small first
 *                                                    sample of seed.ts (a daily window is weighted by the pages it read)
 *   ... --span <from>/<to> --kind daily|catchup      one window in absolute UTC time (daily.ts, from 8 December 2026:
 *                                                    windows.ts plans them so they neither overlap nor leave holes)
 *   ... --dry-run                                    plan only: pages and sample sizes, no Token Info or OHLCV
 *
 * Sampling: the megafilter sorted by creation time is a list of every indexed pool of the window in order, 20 a page.
 * The sample takes whole pages spaced evenly through that list from a random start (systematic sampling), so it covers
 * the whole day and every pool has the same chance, active or not. The number of pages is found from the first page's
 * time span and checked at the end of the list.
 */

/* Sample sizes per launchpad (daily, catch-up, backfill): sample.ts, which weights.ts reads too. */

const args = process.argv.slice(2);
const backfill = args.includes("--backfill");
const dryRun = args.includes("--dry-run");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
/* A missed day, made up later (daily.ts): "--window 24,48" is the day before the last 24 hours, sampled like a daily capture. */
const customWindow = args.includes("--window") ? args[args.indexOf("--window") + 1].split(",").map(Number) : null;
/* An absolute window (8 December 2026): the megafilter's hours are worked out again at every call, so the window does
 * not slide during the run's 20 minutes, and the next window starts exactly where this one ends. */
const span: Span | null = args.includes("--span") ? parseSpan(args[args.indexOf("--span") + 1]) : null;
if (args.includes("--span") && !span) throw new Error("--span wants <from>/<to> in ISO time");
const spanKind = args.includes("--kind") ? args[args.indexOf("--kind") + 1] : "daily";
if (span && !["daily", "catchup"].includes(spanKind)) throw new Error("--kind is daily or catchup");
const captureKind = backfill ? "backfill" : span ? spanKind : customWindow ? "catchup" : "daily";

type Pool = {
  attributes: { address: string; name: string; pool_created_at: string; reserve_in_usd: string | null; fdv_usd: string | null };
  relationships: { base_token: { data: { id: string } }; dex: { data: { id: string } } };
};

const db = await openDb();
const left = await meter(db, 0);
const runId = await startRun(db, `capture-${captureKind}`.replace("capture-daily", "capture"), dryRun ? "dry-run" : span ? spanNote(span) : customWindow ? `window ${customWindow.join("-")}h` : null);

/** A window in hours before now (the old form) or in absolute time; the megafilter wants hours before the call. */
type CaptureWindow = { hourMin: number; hourMax: number } | { span: Span };
/* to 1/10,000 of an hour (0.36 s) */
const hours4 = (ms: number) => Math.round((ms / H) * 10_000) / 10_000;
const hoursOf = (w: CaptureWindow) => ("span" in w ? { hourMin: Math.max(0, hours4(Date.now() - w.span.to)), hourMax: hours4(Date.now() - w.span.from) } : w);

async function page(dex: string, window: CaptureWindow, number: number, cache: Map<number, Pool[]>): Promise<Pool[]> {
  if (cache.has(number)) return cache.get(number)!;
  const { hourMin, hourMax } = hoursOf(window);
  const result = await cg("/onchain/pools/megafilter", { networks: "solana", dexes: dex, pool_created_hour_min: hourMin, pool_created_hour_max: hourMax, sort: "pool_created_at_desc", page: number });
  if (result.status !== 200) throw new Error(`megafilter ${dex} page ${number}: ${result.status} ${JSON.stringify(result.body).slice(0, 160)}`);
  const rows = ((result.body as { data?: Pool[] }).data ?? []);
  cache.set(number, rows);
  return rows;
}

/** The last page with pools: a guess from page 1's time span, then a search around it (a few calls). */
async function lastPage(dex: string, window: CaptureWindow, cache: Map<number, Pool[]>): Promise<number> {
  const first = await page(dex, window, 1, cache);
  const { hourMin, hourMax } = hoursOf(window);
  if (first.length < 20) return first.length ? 1 : 0;
  const times = first.map((pool) => Date.parse(pool.attributes.pool_created_at));
  const spanMs = Math.max(60_000, Math.max(...times) - Math.min(...times));
  let guess = Math.max(2, Math.ceil((((hourMax - hourMin) * 3_600_000) / spanMs) * 1.05));
  let low = 1;
  let high = 0;
  /* Up from the guess until a page is not full, then bisect between the last full page and the first short one. */
  for (let step = 0; step < 6 && !high; step++) {
    const rows = await page(dex, window, guess, cache);
    if (rows.length === 20) {
      low = guess;
      guess *= 2;
    } else high = guess;
  }
  if (!high) return low;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    const rows = await page(dex, window, middle, cache);
    if (rows.length === 20) low = middle;
    else high = middle;
  }
  return (await page(dex, window, high, cache)).length ? high : low;
}

const POOL_COLUMNS = ["address", "token_address", "launchpad", "name", "created_at", "cohort_day", "captured_at", "capture_kind", "age_hours_at_capture", "sample_page", "sample_pages_total", "initial_reserve_usd", "initial_fdv_usd", "capture_window"];
const UPDATE_INFO = `UPDATE pools SET info_status = ?, gt_score = ?, gt_details = ?, mint_authority = ?, freeze_authority = ?, top10_pct = ?, holders_count = ?, dev_holding_pct = ?, has_developer = ?,
  curve_pct = ?, curve_completed = ?, migrated_pool = ?, is_nsfw = ?, categories = ?, token_name = ?, token_symbol = ?, token_description = ?, token_image = ?,
  websites = ?, twitter_handle = ?, telegram_handle = ?, discord_url = ? WHERE address = ?`;
const ACTIVITY_CONFLICT = "ON CONFLICT (address, day_index) DO UPDATE SET volume_usd = excluded.volume_usd, active_hours = excluded.active_hours, fetched_at = excluded.fetched_at";
type Pending = { address: string; token_address: string; created_at: string; capture_kind: string };
const needsInfo = (dex: string, day: string) =>
  db.all<Pending>("SELECT address, token_address, created_at, capture_kind FROM pools WHERE info_status IS NULL AND launchpad = ? AND cohort_day = ?", [dex, day]);

const num = (value: unknown) => (value == null || value === "" ? null : Number(value));
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 300) : null);

async function readInfo(pool: { address: string; token_address: string }) {
  const result = await cg(`/onchain/networks/solana/tokens/${pool.token_address}/info`);
  const a = ((result.body as { data?: { attributes?: Record<string, any> } }).data?.attributes ?? {}) as Record<string, any>;
  const launch = a.launchpad_details ?? null;
  await db.run(UPDATE_INFO, [
    result.status, num(a.gt_score), a.gt_score_details ? JSON.stringify(a.gt_score_details) : null, a.mint_authority ?? null, a.freeze_authority ?? null,
    num(a.holders?.distribution_percentage?.top_10), num(a.holders?.count), num(a.developer_holding_percentage), a.developer_address ? 1 : 0,
    num(launch?.graduation_percentage), launch ? (launch.completed ? 1 : 0) : null, launch?.migrated_destination_pool_address ?? null, a.is_nsfw ? 1 : 0,
    Array.isArray(a.categories) ? a.categories.join("|") : null,
    a.name ?? null, a.symbol ?? null, typeof a.description === "string" ? a.description.slice(0, 2_000) : null,
    /* logo from the same response (no extra call); CoinGecko's "missing.png" placeholder is stored as none */
    typeof a.image_url === "string" && a.image_url && !a.image_url.includes("missing") ? a.image_url : null,
    /* socials at launch from the same response (7 December 2026); only for a successful read, so NULL stays "not read" */
    result.status === 200 ? JSON.stringify(Array.isArray(a.websites) ? a.websites.filter((w: unknown) => typeof w === "string" && w).slice(0, 10) : []) : null,
    text(a.twitter_handle), text(a.telegram_handle), text(a.discord_url),
    pool.address,
  ]);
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
  const rows: unknown[][] = [];
  for (let index = 0; index <= lastIndex; index++) {
    const day = days.get(index) ?? { volume: 0, hours: 0 };
    rows.push([pool.address, index, day.volume, day.hours, now]);
  }
  await db.insertMany("activity", ["address", "day_index", "volume_usd", "active_hours", "fetched_at"], rows, ACTIVITY_CONFLICT);
}

const windows: CaptureWindow[] = backfill
  ? [1, 2, 3, 4, 5, 6, 7].map((day) => ({ hourMin: 24 * day, hourMax: 24 * (day + 1) }))
  : span ? [{ span }]
  : customWindow
    ? [{ hourMin: customWindow[0], hourMax: customWindow[1] }]
    : [{ hourMin: 0, hourMax: 24 }];
const sample = backfill || args.includes("--small") ? BACKFILL_SAMPLE : dailySampleOn(new Date().toISOString()); // the sample in force today (sample.ts)
const summary: string[] = [];

try {
  for (const window of windows) {
    for (const [dex, wanted] of Object.entries(sample)) {
      if (only && !only.includes(dex)) continue;
      const cache = new Map<number, Pool[]>();
      const pages = await lastPage(dex, window, cache);
      const pagesWanted = Math.min(pages, Math.ceil(wanted / 20));
      const step = pages / Math.max(1, pagesWanted);
      const offset = pagesWanted >= pages ? 0 : randomInt(0, Math.max(1, Math.floor(step)));
      const chosen = [...new Set(Array.from({ length: pagesWanted }, (_, index) => Math.min(pages, Math.floor(offset + index * step) + 1)))];
      const { hourMin, hourMax } = hoursOf(window);
      const cohortDay = utcDay(new Date(Date.now() - ((hourMin + hourMax) / 2) * 3_600_000));
      let added = 0;
      if (!dryRun) {
        for (const number of chosen) {
          const rows = (await page(dex, window, number, cache)).map((pool) => {
            const created = pool.attributes.pool_created_at;
            return [
              pool.attributes.address, pool.relationships.base_token.data.id.replace(/^solana_/, ""), dex, pool.attributes.name, created, utcDay(new Date(created)),
              new Date().toISOString(), captureKind, (Date.now() - Date.parse(created)) / 3_600_000, number, pages, num(pool.attributes.reserve_in_usd), num(pool.attributes.fdv_usd),
              span ? spanText(span) : null,
            ];
          });
          added += await db.insertMany("pools", POOL_COLUMNS, rows, "ON CONFLICT (address) DO NOTHING");
        }
        const pending = await needsInfo(dex, cohortDay);
        /* The days the window spans can straddle two UTC dates: take every pool still without info for this launchpad. */
        const pendingAll = [...pending, ...(await needsInfo(dex, utcDay(new Date(Date.now() - hoursOf(window).hourMin * 3_600_000)))), ...(await needsInfo(dex, utcDay(new Date(Date.now() - hoursOf(window).hourMax * 3_600_000))))];
        const seen = new Set<string>();
        for (const pool of pendingAll) {
          if (seen.has(pool.address)) continue;
          seen.add(pool.address);
          await readInfo(pool);
          /* hourly activity only for the old windows (status.ts reads it for the backfill); a window in absolute time
           * (8 December 2026) is captured fresh like a daily one, so its pools get none (about one call a pool saved) */
          if (pool.capture_kind !== "daily" && !span) await readActivity(pool);
        }
      }
      const label = "span" in window ? `${captureKind} ${spanText(window.span)}` : backfill || customWindow ? `${window.hourMin}-${window.hourMax}h` : "24h";
      const line = `${label} ${dex.padEnd(18)} pages=${String(pages).padStart(5)} (~${pages * 20} pools) sampled pages=${chosen.length} new pools=${added} · calls today ${await usedToday(db)}`;
      summary.push(line);
      console.log(line);
    }
  }
} catch (error) {
  if (error instanceof BudgetExhausted) console.log(`STOPPED: ${error.message}. What was saved stays; the next run carries on.`);
  else throw error;
} finally {
  await finishRun(db, runId, callCount());
  console.log(`\nthis run: ${callCount()} calls · today: ${await usedToday(db)} of ${DAILY_LIMIT} · left ${left()}`);
  await db.close();
}
