/**
 * The Weekly report's week (12 December 2026, Matej): the last closed calendar week, Monday to Sunday in UTC, before
 * the day of `ref`. Returns the end of that week in unix seconds: 00:00 UTC of the Monday on or before ref's day. The
 * week is [end - 7 days, end). On a Monday the week that ended at its midnight is the one shown.
 */
export function lastMonday(refMs: number): number {
  const dayStart = Math.floor(refMs / 86_400_000) * 86_400;
  const weekday = (new Date(dayStart * 1000).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  return dayStart - weekday * 86_400;
}
