import { callCount, cg } from "../cg.ts";
import { BudgetExhausted, DAILY_LIMIT, meter, usedToday } from "./budget.ts";
import { finishRun, openDb, startRun, utcDay } from "./db.ts";
import { updateAll } from "./store.ts";

/**
 * Solana Pulse: the daily refresh of every pool still tracked (up to 22 days old), 30 pools a call (pools/multi).
 *
 *   npx tsx scripts/pulse/refresh.ts
 *
 * One snapshot per pool per UTC day: 24h trades, buyers, sellers, volume, liquidity, curve progress, and the shortest
 * window with a trade (5 min … 24 h), which stands in for the time of the last trade without an OHLCV call per pool.
 *
 * A token that graduated off its launchpad's curve trades on in the pool it migrated to; the curve pool itself goes
 * quiet. Its snapshot is therefore read from the destination pool (source_pool says which), so graduating counts as
 * surviving, not as dying.
 */

const TRACK_DAYS = 22;
const db = await openDb();
const left = await meter(db, 0);
const runId = await startRun(db, "refresh");

await db.run("UPDATE pools SET tracking = 0 WHERE tracking = 1 AND created_at < ?", [new Date(Date.now() - TRACK_DAYS * 86_400_000).toISOString()]);
const today = utcDay();
const due = await db.all<{ address: string; created_at: string; migrated_pool: string | null }>(`SELECT p.address, p.created_at, p.migrated_pool FROM pools p
  WHERE p.tracking = 1 AND NOT EXISTS (SELECT 1 FROM snapshots s WHERE s.address = p.address AND s.day = ?)`, [today]);

type PoolRow = { attributes: Record<string, any> };
const num = (value: unknown) => (value == null || value === "" ? null : Number(value));
const WINDOWS = ["m5", "m15", "m30", "h1", "h6", "h24"] as const;
const lastTradeWithin = (transactions: Record<string, { buys?: number; sells?: number }> | undefined) => {
  for (const window of WINDOWS) {
    const counts = transactions?.[window];
    if (counts && (counts.buys ?? 0) + (counts.sells ?? 0) > 0) return window;
  }
  return ">h24";
};

async function readMany(addresses: string[]): Promise<Map<string, PoolRow>> {
  const found = new Map<string, PoolRow>();
  for (let index = 0; index < addresses.length; index += 30) {
    const batch = addresses.slice(index, index + 30);
    const result = await cg(`/onchain/networks/solana/pools/multi/${batch.join(",")}`);
    if (result.status !== 200) {
      console.log(`pools/multi ${result.status}: ${JSON.stringify(result.body).slice(0, 160)}`);
      continue;
    }
    for (const row of ((result.body as { data?: PoolRow[] }).data ?? [])) found.set(String(row.attributes.address), row);
  }
  return found;
}

const SNAPSHOT_COLUMNS = ["address", "taken_at", "day", "age_hours", "reserve_usd", "fdv_usd", "price_usd", "volume_h24", "buys_h24", "sells_h24", "buyers_h24", "sellers_h24",
  "curve_pct", "curve_completed", "migrated_pool", "missing", "last_trade_within", "source_pool"];
const rows: unknown[][] = [];
const insert = { run: (...values: unknown[]) => rows.push(values) };
const setMigrated = (destination: string, address: string) => db.run("UPDATE pools SET migrated_pool = ?, curve_completed = 1 WHERE address = ?", [destination, address]);

let written = 0;
let missing = 0;
let graduated = 0;
try {
  const pools = await readMany(due.map((pool) => pool.address));
  /* Graduated tokens: read the pool they migrated to, known from the capture or from today's read of the curve pool. */
  const destinations = new Map<string, string>();
  for (const pool of due) {
    const launch = pools.get(pool.address)?.attributes.launchpad_details;
    const destination = pool.migrated_pool ?? (launch?.completed ? launch.migrated_destination_pool_address : null);
    if (destination && destination !== pool.address) {
      destinations.set(pool.address, destination);
      if (!pool.migrated_pool) await setMigrated(destination, pool.address);
    }
  }
  const migrated = await readMany([...new Set(destinations.values())]);

  const now = new Date();
  for (const pool of due) {
    const own = pools.get(pool.address);
    const destination = destinations.get(pool.address);
    const row = (destination ? migrated.get(destination) : null) ?? own;
    const ageHours = (now.getTime() - Date.parse(pool.created_at)) / 3_600_000;
    if (!row) {
      insert.run(pool.address, now.toISOString(), today, ageHours, null, null, null, null, null, null, null, null, null, null, destination ?? null, 1, null, null);
      missing += 1;
      continue;
    }
    const a = row.attributes;
    const h24 = a.transactions?.h24 ?? {};
    const launch = own?.attributes.launchpad_details ?? null;
    insert.run(
      pool.address, now.toISOString(), today, ageHours, num(a.reserve_in_usd), num(a.fdv_usd), num(a.base_token_price_usd), num(a.volume_usd?.h24),
      h24.buys ?? null, h24.sells ?? null, h24.buyers ?? null, h24.sellers ?? null,
      num(launch?.graduation_percentage), launch ? (launch.completed ? 1 : 0) : null, destination ?? null, 0, lastTradeWithin(a.transactions), destination ? destination : pool.address
    );
    written += 1;
    if (destination) graduated += 1;
  }
  await db.insertMany("snapshots", SNAPSHOT_COLUMNS, rows, updateAll(SNAPSHOT_COLUMNS, ["address", "day"]));
} catch (error) {
  if (error instanceof BudgetExhausted) console.log(`STOPPED: ${error.message}. The pools not refreshed today are picked up by the next run.`);
  else throw error;
} finally {
  await finishRun(db, runId, callCount(), `due=${due.length} written=${written} missing=${missing} graduated=${graduated}`);
  console.log(`refresh: due ${due.length}, written ${written} (${graduated} read from the pool they graduated to), missing ${missing} · this run ${callCount()} calls · today ${await usedToday(db)} of ${DAILY_LIMIT} · left ${left()}`);
  await db.close();
}
