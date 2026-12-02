import { cg, pacing } from "../cg.ts";
import { utcDay, type Store } from "./db.ts";

/**
 * The day's call budget. Until 2 December 2026 the key was shared with Coinlee (at most about 5,000 calls a day); since
 * then it is the hackathon Analyst key of this project alone (500,000 calls a month, 500 a minute), and daily.ts sets the
 * limit from the month's remaining quota (limitFromQuota). Every
 * call is written to the usage table before it is made; past the limit the job stops with BudgetExhausted, so a run
 * that is cut short leaves what it saved and the next run carries on.
 */
export const DAILY_LIMIT = Number(process.env.PULSE_DAILY_CALL_LIMIT ?? 4_500);

export class BudgetExhausted extends Error {
  constructor(readonly used: number) {
    super(`daily call budget reached (${used} of ${DAILY_LIMIT})`);
  }
}

export async function usedToday(db: Store): Promise<number> {
  const row = await db.get<{ calls: number }>("SELECT calls FROM usage WHERE day = ?", [utcDay()]);
  return Number(row?.calls ?? 0);
}

/**
 * Turns pacing on (240 calls a minute) and counts every call; throws before a call that would pass the limit. The count
 * is read once and kept in memory (one job runs at a time), each call adds one row update.
 * Returns a function giving the calls left today, after the reserve.
 */
export async function meter(db: Store, reserve = 0): Promise<() => number> {
  let day = utcDay();
  let used = await usedToday(db);
  pacing.minIntervalMs = 250;
  pacing.onCall = async () => {
    if (utcDay() !== day) {
      day = utcDay();
      used = await usedToday(db);
    }
    if (used + 1 > DAILY_LIMIT - reserve) throw new BudgetExhausted(used);
    used += 1;
    await db.run("INSERT INTO usage (day, calls) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET calls = usage.calls + 1", [day]);
  };
  return () => DAILY_LIMIT - reserve - used;
}

/** Monthly quota guard (2 December 2026, hackathon key: 500,000 calls a month). */
export const QUOTA = {
  /** Calls a day kept for the app (live market data, token reports) once it is public. */
  appReservePerDay: 2_500,
  /** Some calls cost more than one credit (about 1.3 on average in the first research): divide by this. */
  creditsPerCall: 1.3,
  /** Never more than this in one day's jobs, whatever the quota says. */
  maxPerDay: 8_000,
  /** If /key cannot be read. */
  fallback: 4_500,
};

/**
 * The jobs' call limit for today from the month's remaining quota: (remaining / days left in the month incl. today −
 * the app's reserve) / credits per call, capped at maxPerDay. One call to /key (not counted against the limit it sets).
 */
export async function limitFromQuota(now = new Date()): Promise<{ limit: number; remaining: number | null; daysLeft: number; note: string }> {
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const daysLeft = daysInMonth - now.getUTCDate() + 1;
  try {
    const result = await cg("/key");
    const body = result.body as { current_remaining_monthly_calls?: number; monthly_call_credit?: number; current_total_monthly_calls?: number };
    if (result.status !== 200 || typeof body.current_remaining_monthly_calls !== "number") throw new Error(`/key ${result.status}`);
    const remaining = body.current_remaining_monthly_calls;
    const perDay = remaining / daysLeft - QUOTA.appReservePerDay;
    const limit = Math.max(0, Math.min(QUOTA.maxPerDay, Math.floor(perDay / QUOTA.creditsPerCall)));
    return { limit, remaining, daysLeft, note: `quota: ${remaining} of ${body.monthly_call_credit} left, ${daysLeft} days left in the month → ${limit} calls today` };
  } catch (error) {
    return { limit: QUOTA.fallback, remaining: null, daysLeft, note: `quota not read (${(error as Error).message}): fallback ${QUOTA.fallback} calls today` };
  }
}
