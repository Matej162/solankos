import { BudgetExhausted, meter } from "./budget.ts";
import { callCount, cg } from "../cg.ts";
import { finishRun, openDb, startRun, type Store } from "./db.ts";
import type { Definition } from "./definitions.ts";

/**
 * Time of death from minute OHLCV. GeckoTerminal returns only minutes that had a trade, newest first, up to 1,000 a
 * call (paged with before_timestamp); a dead pool's whole life is usually one call. The candles of the launch pool and,
 * for a graduated token, of the pool it moved to are stored in ohlcv_minutes, so both definitions (and any other
 * threshold) are computed from the same data without new calls.
 *
 * Last real trade: the end of the latest 24-hour window (ending on a traded minute) that meets the definition, with
 * active minutes as a lower bound for trades; buyers are not visible in OHLCV (see definitions.ts). Lifetime = last
 * real trade − creation, 0 when no window ever qualifies. A pool whose last 24 hours (up to the fetch) still qualify is
 * alive: censored at its age.
 *
 * Each run reads the pools never read, and again those younger than 8.5 days at their last read, read over 20 hours
 * ago, that still traded in the 24 hours before that read (a pool silent for a day is not read again), and those whose
 * graduation was found after their last read (the new pool's minutes were not in it).
 *
 *   npx tsx scripts/pulse/lifetimes.ts [--reserve 1500] [--max-pages 4]   (budgeted, resumable)
 */

export { ALIVE_AT_READ_HOURS, HOURLY_RATE_SHARE, lifetime, type Lifetime, type Minute } from "../../lib/core/survival-rules.ts";
import type { Minute } from "../../lib/core/survival-rules.ts";

/** Every pool with its stored minutes (one query), for the curves and insights. */
export async function poolsWithMinutes(db: Store) {
  const pools = await db.all<{ address: string; launchpad: string; created_at: string; observed_at: string; curve_completed: number | null; migrated_pool: string | null; status_age_hours: number | null }>(
    /* status_age_hours: the pool's age at the newest read of its graduation status (Token Info at capture, or a refresh). */
    `SELECT p.address, p.launchpad, p.created_at, f.observed_at, p.curve_completed, p.migrated_pool,
       CASE WHEN (SELECT MAX(s.age_hours) FROM snapshots s WHERE s.address = p.address) > p.age_hours_at_capture
            THEN (SELECT MAX(s.age_hours) FROM snapshots s WHERE s.address = p.address) ELSE p.age_hours_at_capture END AS status_age_hours
     FROM pools p JOIN lifetime_fetch f ON f.address = p.address`
  );
  const minutes = new Map<string, Minute[]>();
  for (const row of await db.all<{ address: string; t: number; volume: number; close: number | null }>("SELECT address, t, volume, close FROM ohlcv_minutes")) {
    if (!minutes.has(row.address)) minutes.set(row.address, []);
    minutes.get(row.address)!.push({ t: Number(row.t), volume: Number(row.volume), close: row.close === null ? null : Number(row.close) });
  }
  return pools.map((pool) => ({
    ...pool,
    createdAt: Date.parse(pool.created_at) / 1000,
    observedAt: Date.parse(pool.observed_at) / 1000,
    minutes: minutes.get(pool.address) ?? [],
  }));
}

async function fetchPool(pool: string, maxPages: number): Promise<{ minutes: Minute[]; complete: boolean; pages: number }> {
  const minutes: Minute[] = [];
  let before: number | undefined;
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await cg(`/onchain/networks/solana/pools/${pool}/ohlcv/minute`, { aggregate: 1, limit: 1000, currency: "usd", before_timestamp: before });
    if (result.status !== 200) throw new Error(`ohlcv ${result.status} for ${pool}`);
    const list = ((result.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
    for (const [t, open, high, , close, volume] of list) minutes.push({ t, volume: volume ?? 0, open, high, close });
    if (list.length < 1000) return { minutes, complete: true, pages: page };
    before = Math.min(...list.map((candle) => candle[0]));
  }
  return { minutes, complete: false, pages: maxPages };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/lifetimes.ts")) {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: number) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
  const db = await openDb();
  const left = await meter(db, option("--reserve", 1_500));
  const maxPages = option("--max-pages", 4);
  const runId = await startRun(db, "lifetimes");

  /* The destination pool: from the latest snapshot if refresh saw the graduation, else from Token Info at capture. */
  const candidates = await db.all<{ address: string; created_at: string; migrated: string | null; observed_at: string | null; last_t: number | null; pools_read: string | null }>(
    `SELECT p.address, p.created_at,
       COALESCE((SELECT s.migrated_pool FROM snapshots s WHERE s.address = p.address AND s.migrated_pool IS NOT NULL ORDER BY s.day DESC LIMIT 1), p.migrated_pool) AS migrated,
       f.observed_at, f.pools AS pools_read, (SELECT MAX(m.t) FROM ohlcv_minutes m WHERE m.address = p.address) AS last_t
     FROM pools p LEFT JOIN lifetime_fetch f ON f.address = p.address ORDER BY p.created_at`
  );
  const now = Date.now();
  const due = candidates.filter((pool) => {
    if (!pool.observed_at) return true;
    /* a graduation found after the last read: read again with the new pool */
    if (pool.migrated && pool.migrated !== pool.address && !(pool.pools_read ?? "").split(",").includes(pool.migrated)) return true;
    const observed = Date.parse(pool.observed_at);
    const ageAtRead = (observed - Date.parse(pool.created_at)) / 86_400_000;
    return ageAtRead < 8.5 && now - observed > 20 * 3_600_000 && pool.last_t !== null && Number(pool.last_t) > observed / 1000 - 86_400;
  });

  let fetched = 0;
  let note = "";
  /* Pools read but not yet written; written 25 at a time in one transaction (round trips to a remote database). */
  const batch: Array<{ address: string; pools: string[]; observedAt: string; complete: boolean; pages: number; rows: unknown[][] }> = [];
  const writeBatch = async () => {
    if (!batch.length) return;
    const items = batch.splice(0);
    await db.tx(async () => {
      for (const item of items) await db.run("DELETE FROM ohlcv_minutes WHERE address = ?", [item.address]);
      await db.insertMany("ohlcv_minutes", ["address", "t", "volume", "open", "high", "close"], items.flatMap((i) => i.rows));
      await db.insertMany("lifetime_fetch", ["address", "pools", "observed_at", "complete", "pages"], items.map((i) => [i.address, i.pools.join(","), i.observedAt, i.complete ? 1 : 0, i.pages]),
        "ON CONFLICT (address) DO UPDATE SET pools = excluded.pools, observed_at = excluded.observed_at, complete = excluded.complete, pages = excluded.pages");
    });
  };
  try {
    for (const pool of due) {
      if (left() < 2 * maxPages) throw new BudgetExhausted(0);
      const pools = [pool.address, ...(pool.migrated && pool.migrated !== pool.address ? [pool.migrated] : [])];
      const observedAt = new Date().toISOString();
      const reads = [];
      for (const address of pools) reads.push(await fetchPool(address, maxPages));
      /* Minutes of both pools summed per minute (a minute can have trades in both, around the migration). */
      /* Volume summed per minute; the price from the pool with more volume that minute. */
      const merged = new Map<number, { volume: number; top: number; open: number | null; high: number | null; close: number | null }>();
      for (const read of reads) {
        for (const minute of read.minutes) {
          const entry = merged.get(minute.t) ?? { volume: 0, top: -1, open: null, high: null, close: null };
          entry.volume += minute.volume;
          if (minute.volume > entry.top) Object.assign(entry, { top: minute.volume, open: minute.open ?? null, high: minute.high ?? null, close: minute.close ?? null });
          merged.set(minute.t, entry);
        }
      }
      batch.push({ address: pool.address, pools, observedAt, complete: reads.every((read) => read.complete), pages: reads.reduce((sum, read) => sum + read.pages, 0),
        rows: [...merged].map(([t, m]) => [pool.address, t, m.volume, m.open, m.high, m.close]) });
      if (batch.length >= 25) await writeBatch();
      fetched += 1;
      if (fetched % 200 === 0) console.log(`lifetimes: ${fetched} of ${due.length}`);
    }
    await writeBatch();
    note = `pools=${fetched} of ${due.length}`;
  } catch (error) {
    await writeBatch();
    note = `stopped after ${fetched} of ${due.length}: ${(error as Error).message}`;
  }
  await finishRun(db, runId, callCount(), note);
  console.log(`lifetimes: ${note}; calls left today ${left()}`);
  await db.close();
}
