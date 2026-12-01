import type { DatabaseSync } from "node:sqlite";
import { pacing } from "../cg.ts";
import { utcDay } from "./db.ts";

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

export function usedToday(db: DatabaseSync): number {
  const row = db.prepare("SELECT calls FROM usage WHERE day = ?").get(utcDay()) as { calls?: number } | undefined;
  return row?.calls ?? 0;
}

/** Turns pacing on (240 calls a minute) and counts every call; throws before a call that would pass the limit. */
export function meter(db: DatabaseSync, reserve = 0) {
  const bump = db.prepare("INSERT INTO usage (day, calls) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1");
  pacing.minIntervalMs = 250;
  pacing.onCall = () => {
    const used = usedToday(db);
    if (used + 1 > DAILY_LIMIT - reserve) throw new BudgetExhausted(used);
    bump.run(utcDay());
  };
  /** Calls left today, after the reserve. */
  return () => DAILY_LIMIT - reserve - usedToday(db);
}
