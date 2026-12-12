import { BudgetExhausted, meter } from "./budget.ts";
import { callCount, cg } from "../cg.ts";
import { createHash } from "node:crypto";
import { finishRun, openDb, startRun, utcDay, type Store } from "./db.ts";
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
 * Each run reads the pools never read, those whose graduation was found after their last read (the new pool's minutes
 * were not in it), and again (6 December 2026, was: every pool that still traded in the 24 hours before its last read)
 * those read over 20 hours ago while younger than 8.5 days that are
 *   - younger than 48 hours now (every pool is read at least once after its first day), or
 *   - alive under the default definition at their last read, or
 *   - dead at their last read and drawn for the day's 5 % check (hash of address and UTC day): a dead pool is otherwise
 *     not read again, so the check measures how often one comes back ("resurrections" in the run's note).
 * Old rule re-read about 70 % of all pools every day (dust trades), so its calls grew with every day of sample.
 *
 *   npx tsx scripts/pulse/lifetimes.ts [--reserve 1500] [--max-pages 4] [--dry-run]   (budgeted, resumable; --dry-run only counts the pools due)
 */

export { ALIVE_AT_READ_HOURS, HOURLY_RATE_SHARE, lifetime, type Lifetime, type Minute } from "../../lib/core/survival-rules.ts";
import { DEAD_CHECK_SHARE, DEFINITIONS, lifetime, YOUNG_HOURS, type Lifetime, type Minute } from "../../lib/core/survival-rules.ts";

/** The day's draw: a fixed share of addresses, a different one each UTC day. */
export const inDeadCheck = (address: string, day = utcDay()) =>
  parseInt(createHash("sha256").update(`${address}|${day}`).digest("hex").slice(0, 8), 16) / 0x1_0000_0000 < DEAD_CHECK_SHARE;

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
  const why = new Map<string, "new" | "graduated" | "young" | "alive" | "deadCheck">();
  /* pools old enough that only their state at the last read decides; their stored minutes are read below */
  const settled: typeof candidates = [];
  for (const pool of candidates) {
    if (!pool.observed_at) { why.set(pool.address, "new"); continue; }
    /* a graduation found after the last read: read again with the new pool */
    if (pool.migrated && pool.migrated !== pool.address && !(pool.pools_read ?? "").split(",").includes(pool.migrated)) { why.set(pool.address, "graduated"); continue; }
    const observed = Date.parse(pool.observed_at);
    const created = Date.parse(pool.created_at);
    if ((observed - created) / 86_400_000 >= 8.5 || now - observed <= 20 * 3_600_000) continue;
    if (now - created < YOUNG_HOURS * 3_600_000) { why.set(pool.address, "young"); continue; }
    if (pool.last_t !== null) settled.push(pool); // never traded: dead, and nothing to come back from a read
  }
  /* state at the last read under the default definition, from the stored minutes (500 pools a query) */
  const before = new Map<string, Lifetime>();
  for (let i = 0; i < settled.length; i += 500) {
    const chunk = settled.slice(i, i + 500);
    const rows = await db.all<{ address: string; t: number; volume: number }>(`SELECT address, t, volume FROM ohlcv_minutes WHERE address IN (${chunk.map(() => "?").join(",")})`, chunk.map((p) => p.address));
    const byPool = new Map<string, Minute[]>();
    for (const row of rows) (byPool.get(row.address) ?? byPool.set(row.address, []).get(row.address)!).push({ t: Number(row.t), volume: Number(row.volume) });
    for (const pool of chunk) {
      const life = lifetime(byPool.get(pool.address) ?? [], Date.parse(pool.created_at) / 1000, Date.parse(pool.observed_at!) / 1000, DEFINITIONS.default);
      if (life.censored) why.set(pool.address, "alive");
      else if (inDeadCheck(pool.address)) { why.set(pool.address, "deadCheck"); before.set(pool.address, life); }
    }
  }
  const due = candidates.filter((pool) => why.has(pool.address));
  const counts: Record<string, number> = {};
  for (const reason of why.values()) counts[reason] = (counts[reason] ?? 0) + 1;
  /* dead pools checked: a new real trade after the last one seen (resurrection), and alive again at this read */
  let checked = 0, resurrected = 0, aliveAgain = 0;
  if (args.includes("--dry-run")) {
    /* what a run would read, without a call */
    console.log(`lifetimes dry run: ${due.length} pools due`, counts);
    await finishRun(db, runId, 0, `dry run: ${due.length} due`);
    await db.close();
    process.exit(0);
  }

  let fetched = 0;
  let note = "";
  let stopped: "budget" | "error" | null = null;
  const skipped: string[] = [];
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
      /* 12 December 2026 (11 December: one pool's HTTP 500 stopped the run at 6,722 of 7,629): a server error on one pool
       * (after cg's own retries) skips that pool, which stays due for the next run; it is logged and the run goes on.
       * 12 December 2026 (Matej; run #53 stopped at 1,152 of 8,240 on an ohlcv 404): a 404 is skipped the same way. */
      try {
        for (const address of pools) reads.push(await fetchPool(address, maxPages));
      } catch (error) {
        const message = (error as Error).message;
        if (!/^ohlcv (5\d\d|404) /.test(message)) throw error;
        skipped.push(pool.address);
        console.log(`lifetimes: skipped ${pool.address}: ${message}`);
        continue;
      }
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
      const old = before.get(pool.address);
      if (old) {
        const after = lifetime([...merged].map(([t, m]) => ({ t, volume: m.volume })), Date.parse(pool.created_at) / 1000, Date.parse(observedAt) / 1000, DEFINITIONS.default);
        checked += 1;
        if (after.hours > old.hours + 1 / 60) resurrected += 1;
        if (after.censored) aliveAgain += 1;
      }
      if (batch.length >= 25) await writeBatch();
      fetched += 1;
      if (fetched % 200 === 0) console.log(`lifetimes: ${fetched} of ${due.length}`);
    }
    await writeBatch();
    note = `pools=${fetched} of ${due.length}${skipped.length ? ` · skipped after a server error or 404: ${skipped.length}` : ""}`;
  } catch (error) {
    await writeBatch();
    stopped = error instanceof BudgetExhausted ? "budget" : "error";
    note = `stopped after ${fetched} of ${due.length}: ${(error as Error).message}${skipped.length ? ` · skipped after a server error or 404: ${skipped.length}` : ""}`;
  }
  const reasons = ["new", "graduated", "young", "alive", "deadCheck"].map((reason) => `${reason} ${counts[reason] ?? 0}`).join(", ");
  note += ` (${reasons}; resurrections: ${resurrected} of ${checked} dead pools checked had a new real trade, ${aliveAgain} alive again)`;
  await finishRun(db, runId, callCount(), note);
  console.log(`lifetimes: ${note}; calls left today ${left()}`);
  await db.close();
  /* 12 December 2026 (Matej): a step stopped before the end is not a success. An error stops it red (exit 1, the daily
   * run fails); the day's call limit is planned (the rest stays due for tomorrow): exit 3, a warning in the daily run. */
  if (stopped === "error") process.exit(1);
  if (stopped === "budget") process.exit(3);
}
