import { pacing } from "../cg.ts";
import { utcDay, type Store } from "./db.ts";

/**
 * The day's call budget (Matej, 1 December 2026: at most about 5,000 calls a day, the key is shared with Coinlee). Every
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
