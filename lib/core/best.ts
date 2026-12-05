/**
 * When a launchpad may be named "best" (Matej, 4 December 2026). One rule for every sentence that names a winner:
 * Survival (best at 3 days), Highlights (launchpad of the day), Weekly (best launchpad) and Launchpads (most ever alive).
 * A share can be shown with its n and interval; a ranking that names a winner cannot carry that caveat, so it needs:
 *
 *   alive        at least 5 tokens behind the share (alive at that hour, or ever alive): the same 5 as the lottery's
 *                "1 in N" (lib/core/odds.ts)
 *   known        at least 20 tokens whose state at that hour is known (died earlier, or observed at least that long)
 *   one window   no single capture window carries more than half of the alive tokens' weight (null: one window by
 *                design, e.g. the latest daily sample)
 *
 * Only launchpads that pass are ranked; when none does, the sentence says there are too few tokens to name one.
 * Why: "after 3 days the best launchpad, Raydium LaunchLab, keeps 7.1% alive" stood on one token. No imports: safe in
 * Node scripts and in the Next.js server.
 */
export const BEST_RULE = { minAlive: 5, minKnown: 20, maxWindowShare: 0.5 };

export type Backing = { alive: number; known: number; topWindowShare: number | null };

export const canName = (b: Backing | null | undefined) =>
  !!b && b.alive >= BEST_RULE.minAlive && b.known >= BEST_RULE.minKnown && (b.topWindowShare === null || b.topWindowShare <= BEST_RULE.maxWindowShare);

/** What the rule asks, for sentences that cannot name a launchpad. */
export const BEST_RULE_TEXT = `at least ${BEST_RULE.minAlive} tokens behind the share, ${BEST_RULE.minKnown} observed, no capture window over half the weight`;

/** Backing of a share from its tokens: alive = counted in the share, known = state known, window = capture window. */
export function backing(items: Array<{ alive: boolean; known: boolean; w: number; window: string }>, oneWindow = false): Backing {
  const alive = items.filter((i) => i.alive && i.known);
  const total = alive.reduce((s, i) => s + i.w, 0);
  const byWindow = new Map<string, number>();
  for (const i of alive) byWindow.set(i.window, (byWindow.get(i.window) ?? 0) + i.w);
  const top = total ? Math.max(...byWindow.values()) / total : 0;
  return { alive: alive.length, known: items.filter((i) => i.known).length, topWindowShare: oneWindow ? null : top };
}

/**
 * Numbers about tokens alive at some age (Matej, 4 December 2026): a Kaplan–Meier point, a median lifetime, "alive at
 * 24 h if alive at 1 h", a share alive at 1 h. Each is shown only when at least MIN_ALIVE sampled tokens were still
 * alive and observed at that age; otherwise the page shows "–" and tooFew(k). The same 5 as the best-launchpad rule
 * and the lottery's "1 in N". A curve ends at the last hour that passes.
 */
export const MIN_ALIVE = BEST_RULE.minAlive;
export const enoughAlive = (alive: number | null | undefined) => (alive ?? 0) >= MIN_ALIVE;
export const tooFew = (k: number) => `too few tokens observed this long yet (${k} so far)`;
/** "observed for 3.5 days so far": the oldest sampled token's age at its last read. */
export const observedFor = (hours: number) => `observed for ${hours < 48 ? `${Math.floor(hours)} hours` : `${(hours / 24).toFixed(1)} days`} so far`;

/** At least this many launchpads must pass the whole rule before one is named best (5 December 2026): with a single
 * one passing, it is "best" only because it has the largest sample (pump.fun 0.3% at 24 h, strict), not the best
 * survival. */
export const MIN_LAUNCHPADS = 2;
export const TOO_FEW_LAUNCHPADS = "too few launchpads with enough tokens to compare yet";

/**
 * The launchpad a sentence may name "best" (4–5 December 2026): the highest share among launchpads with at least
 * MIN_ALIVE tokens behind it, and only if that one passes the whole rule and at least MIN_LAUNCHPADS launchpads pass it.
 * A launchpad that fails the rule is not passed over for a lower one: with two daily windows in a week, Meteora DBC
 * (33% ever alive, most of it from one day) failed the window check and LetsBonk (9%) would have been named best.
 *   reason  named | fewLaunchpads (the top one passes, fewer than MIN_LAUNCHPADS do) | tooFew (the top one fails) |
 *           none (no launchpad has MIN_ALIVE tokens behind its share)
 */
export function bestOf<T>(items: T[], share: (t: T) => number, back: (t: T) => Backing | null | undefined) {
  const passing = items.filter((t) => canName(back(t))).length;
  const contenders = items.filter((t) => enoughAlive(back(t)?.alive));
  if (!contenders.length) return { best: null, reason: "none" as const, passing };
  const top = contenders.reduce((a, b) => (share(b) > share(a) ? b : a));
  if (!canName(back(top))) return { best: null, reason: "tooFew" as const, passing };
  if (passing < MIN_LAUNCHPADS) return { best: null, reason: "fewLaunchpads" as const, passing };
  return { best: top, reason: "named" as const, passing };
}
export type BestReason = ReturnType<typeof bestOf>["reason"];

/** The launchpad to name best, or null (bestOf says why). */
export function pickBest<T>(items: T[], share: (t: T) => number, back: (t: T) => Backing | null | undefined): T | null {
  return bestOf(items, share, back).best;
}
