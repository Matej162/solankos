/**
 * Liquidity of a graduate's new pool (7 December 2026): one rule for Launchpads (Graduation theater) and Odds (the
 * ladder's "i" and the graduation Q&A). Unknown liquidity (never read) is left out, never counted as $0; the median is
 * the middle value (the upper one of the two for an even count), and n is the graduates with a known liquidity.
 */
export type GraduateLiquidity = { launchpad: string; dex: string | null; reserve: number | null };

export const medianOf = (values: number[]) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

/** Median and n (known liquidity only) per launchpad. */
export function liquidityByLaunchpad(dots: GraduateLiquidity[]) {
  const out: Record<string, { median: number | null; known: number; unknown: number }> = {};
  for (const lp of new Set(dots.map((d) => d.launchpad))) {
    const all = dots.filter((d) => d.launchpad === lp);
    const known = all.filter((d) => d.reserve !== null).map((d) => d.reserve!);
    out[lp] = { median: medianOf(known), known: known.length, unknown: all.length - known.length };
  }
  return out;
}

/** "$0.50" under $1, "$1.2k" from $1,000, else whole dollars. */
export const fmtLiquidity = (v: number) => (v < 1 ? `$${v.toFixed(2)}` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(0)}`);
