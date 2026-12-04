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
