import { callCount, cg } from "../cg.ts";
import { BudgetExhausted, DAILY_LIMIT, meter, meterFlush, usedToday } from "./budget.ts";
import { openDb } from "./db.ts";

/**
 * Solana Pulse: the activity of graduated tokens after they left the curve, for pools whose days were rebuilt from OHLCV
 * (backfill, catch-up). The curve pool goes quiet at graduation; the token trades on in the pool it migrated to, so a
 * graduated token counted only on its curve pool would look dead. One OHLCV call per destination pool; its volume and
 * trading hours are added to the token's days (hours capped at 24).
 *
 *   npx tsx scripts/pulse/graduated.ts
 */
const db = await openDb();
const left = await meter(db, 0);
const due = await db.all<{ address: string; created_at: string; migrated_pool: string }>(`SELECT address, created_at, migrated_pool FROM pools
  WHERE capture_kind != 'daily' AND capture_window IS NULL AND migrated_pool IS NOT NULL AND migrated_pool != address AND graduated_activity_at IS NULL`);
/* capture_window IS NULL: a window in absolute time (8 December 2026) reads no daily activity (capture.ts), so nothing to add to */

const ADD_CONFLICT = `ON CONFLICT (address, day_index) DO UPDATE SET volume_usd = activity.volume_usd + excluded.volume_usd,
  active_hours = CASE WHEN activity.active_hours + excluded.active_hours > 24 THEN 24 ELSE activity.active_hours + excluded.active_hours END, fetched_at = excluded.fetched_at`;

let merged = 0;
try {
  for (const pool of due) {
    const result = await cg(`/onchain/networks/solana/pools/${pool.migrated_pool}/ohlcv/hour`, { limit: 1000, currency: "usd" });
    const candles = ((result.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
    const created = Date.parse(pool.created_at) / 1000;
    const days = new Map<number, { volume: number; hours: number }>();
    for (const [time, , , , , volume] of candles) {
      const index = Math.floor((time + 3_600 - created) / 86_400);
      if (index < 0 || !(volume > 0)) continue;
      const day = days.get(index) ?? { volume: 0, hours: 0 };
      day.volume += volume;
      day.hours += 1;
      days.set(index, day);
    }
    const now = new Date().toISOString();
    await db.tx(async () => {
      await db.insertMany("activity", ["address", "day_index", "volume_usd", "active_hours", "fetched_at"], [...days].map(([index, day]) => [pool.address, index, day.volume, day.hours, now]), ADD_CONFLICT);
      await db.run("UPDATE pools SET graduated_activity_at = ? WHERE address = ?", [now, pool.address]);
    });
    merged += 1;
  }
} catch (error) {
  if (error instanceof BudgetExhausted) console.log(`STOPPED: ${error.message}. The rest are picked up by the next run.`);
  else throw error;
} finally {
  console.log(`graduated: ${merged} of ${due.length} merged · this run ${callCount()} calls · today ${await usedToday(db)} of ${DAILY_LIMIT} · left ${left()}`);
  await meterFlush();
  await db.close();
}
