/** A traded minute (same shape as Minute in survival-rules.ts; repeated so this file has no imports). */
type Minute = { t: number; volume: number; close?: number | null };

/**
 * The lottery rule (Odds page, Token report, daily cache), one source: baseline = volume-weighted close of minutes
 * 5–15 after launch; peak = the highest price that held for two consecutive traded minutes (the lower close of the
 * pair), the first with at least MIN_MINUTE_USD of volume. A one-minute spike when a pool is drained is not a price
 * anyone could sell at. Returns null without a trade in minutes 5–15.
 */
export const LOTTERY_RULE = { baselineFromMin: 5, baselineToMin: 15, minMinuteUsd: 50, multiples: [2, 10, 100, 1000], minHitsForPoint: 5 };

/**
 * How "1 in N" is shown, weighted or one launchpad alone (Matej, 3 December 2026): a point estimate only from minHitsForPoint tokens up; with
 * fewer it would be false precision (one token's weight decides it), so the page says "k tokens of n measured" and
 * "at best about 1 in {CI end}"; with none, "none of n" and "at best 1 in {CI end}".
 */
export function lotteryText(r: { k: number; n: number; oneIn: number | null; oneInLow: number | null; oneInHigh: number | null }, short = false) {
  const f = (v: number) => Math.round(v).toLocaleString("en-US");
  if (!r.n) return { kind: "empty" as const, main: "–", sub: "no data" };
  if (r.k >= LOTTERY_RULE.minHitsForPoint) return { kind: "point" as const, main: `1 in ${f(r.oneIn!)}`, sub: `${f(r.oneInLow!)}–${r.oneInHigh ? f(r.oneInHigh) : "∞"}` };
  if (r.k) return { kind: "few" as const, main: short ? `${r.k} of ${f(r.n)} measured` : `${r.k} token${r.k > 1 ? "s" : ""} of ${f(r.n)} measured`, sub: r.oneInLow ? `at best about 1 in ${f(r.oneInLow)}` : "" };
  return { kind: "none" as const, main: `none of ${f(r.n)}`, sub: r.oneInLow ? `at best 1 in ${f(r.oneInLow)}` : "" };
}

/** The lottery's entry price: volume-weighted close of minutes 5–15, or null without a trade there. */
export function lotteryEntry(minutes: Minute[], createdAt: number): number | null {
  const from = createdAt + LOTTERY_RULE.baselineFromMin * 60, to = createdAt + LOTTERY_RULE.baselineToMin * 60;
  const window = minutes.filter((m) => m.t >= from && m.t < to && m.close != null && m.volume > 0);
  const volume = window.reduce((s, m) => s + m.volume, 0);
  return volume ? window.reduce((s, m) => s + m.close! * m.volume, 0) / volume : null;
}

/** The lottery's peak over minutes in [from, until) with the minute it starts (same rule as lotteryMultiple), or null. */
export function lotteryPeak(minutes: Minute[], from: number, until = Infinity): { value: number; t: number; t2: number } | null {
  const later = minutes.filter((m) => m.t >= from && m.t < until && m.close != null).sort((a, b) => a.t - b.t);
  let best: { value: number; t: number; t2: number } | null = null;
  for (let i = 0; i + 1 < later.length; i++) {
    if (later[i].volume < LOTTERY_RULE.minMinuteUsd) continue;
    const v = Math.min(later[i].close!, later[i + 1].close!);
    if (!best || v > best.value) best = { value: v, t: later[i].t, t2: later[i + 1].t };
  }
  return best;
}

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

/**
 * Launch traits on Odds (Matej, 6 December 2026): "best vs worst band". A band is shown only with TRAIT_RULE.minBand
 * tokens; a "× gap" only when the two shown bands compared both have that many and both have minBestAlive tokens alive
 * (by the chosen outcome; 7 December 2026: the worse band too). With the better band at minBestAlive and the worse
 * below it: "few/none alive in the lower band" with counts. Otherwise "no clear difference yet".
 * A trait where one band holds oneBandShare of the tokens with it read (the rest fewer than minBand together) cannot
 * separate survivors and is one sentence. Pure: the page and the tests use it; scripts/pulse/audit.ts writes it again.
 */
export const TRAIT_RULE = { minBand: 30, minBestAlive: 5, oneBandShare: 0.9 };
export type TraitBand = { label: string; k: number; n: number; pct: number | null; k24?: number; pct24?: number | null };
export type TraitOutcome = "ever" | "alive24";

export function traitOneBand(bands: TraitBand[]): TraitBand | null {
  const known = bands.reduce((s, b) => s + b.n, 0);
  if (!known) return null;
  const top = bands.reduce((a, b) => (b.n > a.n ? b : a));
  return top.n / known >= TRAIT_RULE.oneBandShare && known - top.n < TRAIT_RULE.minBand ? top : null;
}

export function traitCompare(bands: TraitBand[], outcome: TraitOutcome) {
  const k = (b: TraitBand) => (outcome === "ever" ? b.k : b.k24 ?? 0);
  const pct = (b: TraitBand) => (outcome === "ever" ? b.pct : b.pct24 ?? null) ?? 0;
  const shown = bands.filter((b) => b.n >= TRAIT_RULE.minBand);
  if (shown.length < 2) return { shown, best: shown[0] ?? null, worst: null, gap: null as number | null, bestAlive: shown[0] ? k(shown[0]) : 0, worstAlive: null as number | null };
  const sorted = [...shown].sort((a, b) => pct(b) - pct(a));
  const best = sorted[0], worst = sorted[sorted.length - 1];
  /* both bands need minBestAlive hits (Matej, 7 December 2026): with 1–4 in the lower band one token, or one token's
   * launch weight, decides the ratio (a weighted 1 of 2,710 gave "1597×"); then counts only, no ratio */
  const gap = k(best) >= TRAIT_RULE.minBestAlive && k(worst) >= TRAIT_RULE.minBestAlive && pct(worst) > 0 && pct(best) > pct(worst) ? pct(best) / pct(worst) : null;
  return { shown, best, worst, gap, bestAlive: k(best), worstAlive: k(worst) };
}

/** The label when there is no "× gap": counts without a ratio. */
export function noGapText(c: ReturnType<typeof traitCompare>, n: (v: number) => string, what = "alive") {
  if (c.gap !== null) return null;
  if (c.worst && c.bestAlive >= TRAIT_RULE.minBestAlive && (c.worstAlive ?? 0) < TRAIT_RULE.minBestAlive) {
    return `${c.worstAlive ? "few" : "none"} ${what} in the lower band · ${c.worstAlive} of ${n(c.worst.n)}`;
  }
  return null;
}

/** "6.9×" under 10, "22×" from 10 (the same rounding as shares elsewhere). */
export const gapText = (g: number) => `${g >= 9.95 ? g.toFixed(0) : g.toFixed(1)}×`;
