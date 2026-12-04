/**
 * What a launchpad's survival curve says about a token that is still alive at some age (4 December 2026): the
 * Kaplan–Meier conditional share S(B) / S(A) = "of tokens still alive at A, X% were still alive at B". A record of what
 * happened to the sample, not a forecast, and no adjustment for the token's own traits.
 *
 * The curve is known only on its grid (CURVE_HOURS) and only up to its last shown hour: a point needs at least 5 sampled
 * tokens alive and observed at that age (lib/core/best.ts), and alive counts only fall, so the shown points are a prefix
 * of the grid. A is the largest grid hour not after the token's age (the page says both), B any later shown hour. With
 * no shown point at A, or none after it, the page says there are too few tokens observed this long yet. No imports: safe
 * in Node scripts and in the Next.js server.
 */
export const CURVE_HOURS = [...Array.from({ length: 25 }, (_, hour) => hour), ...[2, 3, 4, 5, 6, 7].map((day) => day * 24)];

export type OutlookPoint = { hours: number; survival: number; backing?: { alive: number } };
/* k of n behind a conditional share and its 95 % Wilson interval (in %): k = tokens alive at B, n = tokens alive at A
 * whose state at B is known. The share itself is the weighted Kaplan–Meier ratio; the interval is on the plain counts. */
export type Counts = { k: number; n: number; low: number; high: number };

/** Wilson score interval, 95 %, in percent (written again in scripts/pulse/audit.ts). */
export function wilsonCI(k: number, n: number) {
  if (!n) return { low: 0, high: 100 };
  const z = 1.96, z2 = z * z, p = k / n;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, mid - half) * 100, high: Math.min(1, mid + half) * 100 };
}
/** k of n for S(b) / S(a) from a curve's cached counts (null when the cache has none). */
export function countsFor(a: number, b: number, aliveByHour?: Record<string | number, number>, pairN?: Record<string | number, Record<string | number, number>>): Counts | null {
  const n = pairN?.[a]?.[b], k = aliveByHour?.[b];
  if (n === undefined || k === undefined) return null;
  return { k: Number(k), n: Number(n), ...wilsonCI(Number(k), Number(n)) };
}
/** "5 of 5 · 95% CI 57–100%" */
export const countsText = (c: Counts) => `${c.k} of ${c.n} · 95% CI ${Math.round(c.low)}–${Math.round(c.high)}%`;
export type Outlook =
  | { kind: "ok"; from: number; n: number; to: number; share: number; counts: Counts | null; horizons: Array<{ to: number; after: number; share: number; alive: number; counts: Counts | null }>; halfGone: { at: number; after: number } | null; forward: Array<{ hours: number; after: number; share: number; alive: number }> }
  /* fewer than 5 tokens alive at A (at = A) or at the next grid hour (at > A): nothing is shown; k = how many so far */
  | { kind: "tooFew"; from: number; at: number; k: number };

/** The grid hour a token of this age is compared at: the largest grid hour not after its age. */
export const gridHourAt = (ageHours: number) => CURVE_HOURS.filter((h) => h <= Math.max(0, ageHours)).at(-1) ?? 0;

/**
 * Conditional survival from age A on. aliveByHour: tokens alive at every grid hour (also where the curve no longer
 * shows a point), for "k so far". Horizons: A+1, A+3, A+6, A+12 h and 24 h, 2, 3, 7 d where they lie on the shown
 * curve, plus its last shown hour; the headline uses the last (largest) one.
 */
export function outlook(points: OutlookPoint[], ageHours: number, aliveByHour: Record<string | number, number> = {}, pairN?: Record<string | number, Record<string | number, number>>): Outlook {
  const from = gridHourAt(ageHours);
  const at = points.find((p) => p.hours === from);
  const k = (h: number) => Number(aliveByHour[h] ?? 0);
  if (!at || !at.survival) return { kind: "tooFew", from, at: from, k: k(from) };
  const later = points.filter((p) => p.hours > from);
  if (!later.length) {
    const next = CURVE_HOURS.find((h) => h > from) ?? from;
    return { kind: "tooFew", from, at: next, k: k(next) };
  }
  const alive = (p: OutlookPoint) => p.backing?.alive ?? 0;
  const forward = later.map((p) => ({ hours: p.hours, after: p.hours - from, share: p.survival / at.survival, alive: alive(p) }));
  const last = forward.at(-1)!;
  const wanted = new Set([from + 1, from + 3, from + 6, from + 12, 24, 48, 72, 168, last.hours]);
  const horizons = forward.filter((p) => wanted.has(p.hours)).map((p) => ({ to: p.hours, after: p.after, share: p.share, alive: p.alive, counts: countsFor(from, p.hours, aliveByHour, pairN) }));
  const half = forward.find((p) => p.share <= 0.5);
  return { kind: "ok", from, n: alive(at), to: last.hours, share: last.share, counts: countsFor(from, last.hours, aliveByHour, pairN), horizons, halfGone: half ? { at: half.hours, after: half.after } : null, forward };
}

/** "5 h", "2 days", "launch": a grid hour in words. */
export const gridLabel = (h: number) => (h === 0 ? "launch" : h < 48 ? `${h} h` : `${h / 24} days`);
