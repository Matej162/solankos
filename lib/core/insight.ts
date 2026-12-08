/**
 * Insight of the day (Matej, 8 December 2026). scripts/pulse/cache.ts computes every candidate that passes its own rule
 * (n, at least 5 tokens behind a share, the best-launchpad rule, TRAIT_RULE for comparisons, never a ratio without its
 * base); this file decides which one a day shows. No imports: safe in Node scripts and in the Next.js server.
 *
 * Rule: candidates in the fixed order INSIGHT_ORDER. For day D, the first valid candidate after the one shown on D−1
 * (in that order, wrapping around) that was not shown in the NO_REPEAT_DAYS days before D; if every valid one was, the
 * valid one shown longest ago. The daily job stores the pick for today and tomorrow (UTC) and never changes a stored
 * day, so every visitor sees the same insight all day.
 */
export const INSIGHT_ORDER = [
  "never-alive", "first-hour", "median-life", "instant-graduation", "ever-alive", "pump-graduation",
  "lottery-2x", "launchpad-of-day", "gt-score", "early-trading", "bags-liquidity", "chasing",
] as const;
export const NO_REPEAT_DAYS = 7;

export type Insight = { id: string; highlight: string; text: string; n: string; note: string; link: string };
export type Picks = Record<string, string>;

export const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const shift = (day: string, days: number) => dayOf(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000);

/** The id shown on `day`, from the valid ids and the picks of earlier days. */
export function pickInsight(valid: string[], picks: Picks, day: string): string | null {
  const order = INSIGHT_ORDER.filter((id) => valid.includes(id));
  if (!order.length) return null;
  const recent = new Set(Array.from({ length: NO_REPEAT_DAYS }, (_, i) => picks[shift(day, -(i + 1))]).filter(Boolean));
  const prev = picks[shift(day, -1)];
  const at = prev ? INSIGHT_ORDER.indexOf(prev as (typeof INSIGHT_ORDER)[number]) : -1;
  const after = [...INSIGHT_ORDER.slice(at + 1), ...INSIGHT_ORDER.slice(0, at + 1)].filter((id) => valid.includes(id));
  const fresh = after.find((id) => !recent.has(id));
  if (fresh) return fresh;
  /* every valid one was shown in the last NO_REPEAT_DAYS days: the one shown longest ago */
  const last = (id: string) => Math.max(-1, ...Object.entries(picks).filter(([d, x]) => x === id && d < day).map(([d]) => Date.parse(d)));
  return order.reduce((a, b) => (last(b) < last(a) ? b : a));
}

/** Picks for `days` (in order), keeping the stored ones. */
export function planPicks(valid: string[], stored: Picks, days: string[]): Picks {
  const picks = { ...stored };
  for (const day of days) if (!picks[day]) { const id = pickInsight(valid, picks, day); if (id) picks[day] = id; }
  return picks;
}

/** Today's insight: the stored pick if it is still valid, else the rule on the stored picks of earlier days. */
export function insightFor<T extends { id: string }>(list: T[], picks: Picks, now = Date.now()): T | null {
  const day = dayOf(now);
  const stored = list.find((i) => i.id === picks[day]);
  if (stored) return stored;
  const id = pickInsight(list.map((i) => i.id), Object.fromEntries(Object.entries(picks).filter(([d]) => d < day)), day);
  return list.find((i) => i.id === id) ?? null;
}

/** A share in a sentence: two decimals under 1%, one under 10%, none above (as on Odds). */
export const pcOf = (v: number) => (v === 0 ? "0%" : v < 0.995 ? `${v.toFixed(2)}%` : v < 9.95 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);
