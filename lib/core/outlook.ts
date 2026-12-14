/**
 * What one launchpad's sample says about a token still alive at some age (4 December 2026): "of tokens still alive at
 * A, X% were still alive at B". One launchpad, so plain counts, no weights (weights only where launchpads are mixed):
 *
 *   n   tokens alive at A whose last read came at least B hours after creation (they had time to reach B), whatever
 *       happened to them; chosen by observation time, not by outcome, so tokens too young to know about bias nothing
 *   k   of those, the tokens alive at B
 *   X   k / n, with the 95 % Wilson interval on the same k and n
 *
 * A is the largest grid hour (CURVE_HOURS) not after the token's age (the page says both); it needs at least 5 tokens
 * alive (lib/core/best.ts). A horizon B is shown only with k >= 5. With none, the page says there are too few tokens
 * observed this long yet. No imports: safe in Node scripts and in the Next.js server.
 */
/* every hour to 7 days (15 December 2026, Matej): the same method and rules, denser points, so a token is placed at
 * its own age (to the hour) and "a day later" is always +24 h */
export const CURVE_HOURS = Array.from({ length: 169 }, (_, hour) => hour);
const MIN_ALIVE = 5; /* = MIN_ALIVE in lib/core/best.ts (no imports here) */

/** The horizons b kept for each a in pairs (15 December 2026, with the hourly grid): what the pages read, a+1, a+3,
 * a+6, a+12 and a day later (a+24), and every whole day; the full a × b matrix would be about 14,000 cells a curve. */
export const pairTargets = (a: number) => [...new Set([a + 1, a + 3, a + 6, a + 12, a + 24, 1, 3, 6, 12, 24, 48, 72, 96, 120, 144, 168])].filter((b) => b > a && b <= 168).sort((x, y) => x - y);

/** pairs[a][b] = [k, n] as above; plain[t] = [k, n]: of all tokens read at least t hours after creation, k alive at t. */
export type Pairs = Record<string | number, Record<string | number, [number, number]>>;
export type Plain = Record<string | number, [number, number]>;
export type Share = { k: number; n: number; share: number; low: number; high: number };
export type Outlook =
  | { kind: "ok"; from: number; aliveAtA: number; to: number; head: Share; horizons: Array<Share & { to: number; after: number }>; halfGone: { at: number; after: number } | null; forward: Array<Share & { hours: number; after: number }> }
  /* fewer than 5 tokens alive at A (at = A), or at no later hour among those that had time to get there (at > A) */
  | { kind: "tooFew"; from: number; at: number; k: number };

/** Wilson score interval, 95 %, in percent (written again in scripts/pulse/audit.ts). */
export function wilsonCI(k: number, n: number) {
  if (!n) return { low: 0, high: 100 };
  const z = 1.96, z2 = z * z, p = k / n;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, mid - half) * 100, high: Math.min(1, mid + half) * 100 };
}
export const shareOf = (k: number, n: number): Share => ({ k, n, share: n ? k / n : 0, ...wilsonCI(k, n) });
/** "5 of 10 · 95% CI 24–76%" */
export const countsText = (c: { k: number; n: number; low: number; high: number }) => `${c.k.toLocaleString("en-US")} of ${c.n.toLocaleString("en-US")} · 95% CI ${Math.round(c.low)}–${Math.round(c.high)}%`;

/** The grid hour a token of this age is compared at: the largest grid hour not after its age. */
export const gridHourAt = (ageHours: number) => CURVE_HOURS.filter((h) => h <= Math.max(0, ageHours)).at(-1) ?? 0;

/** The grid hour of a token of this age in a given cache: its curve's own grid (the hours its plain counts carry), so a
 * cache written before the hourly grid (hourly to 24 h, then daily) still reads right until it is computed again. */
export const curveHourAt = (plain: Plain | undefined | null, ageHours: number) => {
  const hours = plain ? Object.keys(plain).map(Number).filter(Number.isFinite) : [];
  return hours.length ? hours.filter((h) => h <= Math.max(0, ageHours)).sort((a, b) => a - b).at(-1) ?? 0 : gridHourAt(ageHours);
};
/** A day after A in a cache: A + 24 h where its pairs have it, else the first later hour they have (the older grid). */
export const dayAfter = (pairs: Pairs | undefined | null, a: number) => {
  const row = pairs?.[a];
  if (!row) return CURVE_HOURS.includes(a + 24) ? a + 24 : null;
  if (row[a + 24]) return a + 24;
  return Object.keys(row).map(Number).filter((b) => b >= a + 24).sort((x, y) => x - y)[0] ?? null;
};

/** k of n from A to B (null when the cache has no such pair). */
export const pairShare = (pairs: Pairs | undefined, a: number, b: number) => { const kn = pairs?.[a]?.[b]; return kn ? shareOf(kn[0], kn[1]) : null; };

/**
 * From age A on. Horizons: A+1, A+3, A+6, A+12 h and 24 h, 2, 3, 7 d where shown, plus the last shown hour, which the
 * headline uses. aliveByHour: tokens alive at each grid hour, for "k so far".
 */
export function outlook(ageHours: number, pairs: Pairs | undefined, aliveByHour: Record<string | number, number> = {}): Outlook {
  const from = gridHourAt(ageHours);
  const aliveAtA = Number(aliveByHour[from] ?? 0);
  if (aliveAtA < MIN_ALIVE) return { kind: "tooFew", from, at: from, k: aliveAtA };
  const forward = CURVE_HOURS.filter((b) => b > from).map((b) => ({ hours: b, after: b - from, s: pairShare(pairs, from, b) }))
    .filter((x): x is { hours: number; after: number; s: Share } => !!x.s && x.s.k >= MIN_ALIVE).map((x) => ({ hours: x.hours, after: x.after, ...x.s }));
  if (!forward.length) {
    const next = CURVE_HOURS.find((h) => h > from) ?? from;
    return { kind: "tooFew", from, at: next, k: pairs?.[from]?.[next]?.[0] ?? Number(aliveByHour[next] ?? 0) };
  }
  const last = forward.at(-1)!;
  const wanted = new Set([from + 1, from + 3, from + 6, from + 12, 24, 48, 72, 168, last.hours]);
  const horizons = forward.filter((p) => wanted.has(p.hours)).map(({ hours, after, ...s }) => ({ to: hours, after, ...s }));
  const half = forward.find((p) => p.share <= 0.5);
  const head: Share = { k: last.k, n: last.n, share: last.share, low: last.low, high: last.high };
  return { kind: "ok", from, aliveAtA, to: last.hours, head, horizons, halfGone: half ? { at: half.hours, after: half.after } : null, forward };
}

/** "5 h", "2 days", "launch": a grid hour in words. */
export const gridLabel = (h: number) => (h === 0 ? "launch" : h < 48 ? `${h} h` : h % 24 === 0 ? `${h / 24} days` : `${+(h / 24).toFixed(1)} days`);

/* 12 December 2026 (Matej): the interval is not visible text any more, only in an "i" or a tooltip, in plain words */
/** "5 of 10" */
export const kOfN = (c: { k: number; n: number }) => `${c.k.toLocaleString("en-US")} of ${c.n.toLocaleString("en-US")}`;
/** "With this sample size, the true rate is likely between 24% and 76%." */
export const ciText = (c: { low: number; high: number }, digits = 0) => `With this sample size, the true rate is likely between ${c.low.toFixed(digits)}% and ${c.high.toFixed(digits)}%.`;
