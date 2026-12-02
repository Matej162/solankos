/** A traded minute (same shape as Minute in survival-rules.ts; repeated so this file has no imports). */
type Minute = { t: number; volume: number; close?: number | null };

/**
 * The lottery rule (Odds page, Token report, daily cache), one source: baseline = volume-weighted close of minutes
 * 5–15 after launch; peak = the highest price that held for two consecutive traded minutes (the lower close of the
 * pair), the first with at least MIN_MINUTE_USD of volume. A one-minute spike when a pool is drained is not a price
 * anyone could sell at. Returns null without a trade in minutes 5–15.
 */
export const LOTTERY_RULE = { baselineFromMin: 5, baselineToMin: 15, minMinuteUsd: 50, multiples: [2, 10, 100, 1000] };

export function lotteryMultiple(minutes: Minute[], createdAt: number, fromMin = LOTTERY_RULE.baselineFromMin, toMin = LOTTERY_RULE.baselineToMin): number | null {
  const from = createdAt + fromMin * 60, to = createdAt + toMin * 60;
  const window = minutes.filter((m) => m.t >= from && m.t < to && m.close != null && m.volume > 0);
  const volume = window.reduce((s, m) => s + m.volume, 0);
  if (!volume) return null;
  const baseline = window.reduce((s, m) => s + m.close! * m.volume, 0) / volume;
  const later = minutes.filter((m) => m.t >= to && m.close != null).sort((a, b) => a.t - b.t);
  let peak = 0;
  for (let i = 0; i + 1 < later.length; i++) if (later[i].volume >= LOTTERY_RULE.minMinuteUsd) peak = Math.max(peak, Math.min(later[i].close!, later[i + 1].close!));
  return peak / baseline;
}
