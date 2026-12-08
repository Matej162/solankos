import type { Lifetime } from "./lifetimes.ts";
import { pagesWanted } from "./sample.ts";

/**
 * Launch weighting (3 December 2026). The sample takes a fixed number of pages per launchpad and day, so a sampled
 * Bags token stands for a handful of launches and a sampled pump.fun token for dozens. Numbers about "new tokens" are
 * therefore weighted: each pool counts pages indexed / pages sampled of its launchpad in its capture window. PumpSwap pools
 * are graduated pump.fun tokens, not launches: they are left out of every launch number and shown only "after
 * graduation".
 *
 * Capture window: the 24 h before one daily capture run (keyed by the UTC day the run captured the pool), or one
 * backfill day (keyed by the pool's creation day). Launches indexed = CoinGecko's page count for that window × 20.
 */

export const GRADUATED = "pumpswap";
export const isLaunch = (launchpad: string) => launchpad !== GRADUATED;

type WindowPool = { address: string; launchpad: string; capture_kind: string; cohort_day: string; captured_at: string; sample_pages_total: number | null; sample_page?: number | null; capture_window?: string | null };

/** The middle of an absolute capture window "<from>/<to>" as a UTC day. */
const middleDay = (span: string) => { const [a, b] = span.split("/").map(Date.parse); return new Date((a + b) / 2).toISOString().slice(0, 10); };

/**
 * A daily window is keyed by the UTC day its run captured; a backfill or old catch-up window by the pool's creation day.
 * A catch-up captured with an absolute window (from 8 December 2026, windows.ts) is keyed by that window itself (its
 * middle day first), so two catch-ups whose pools were born on the same day stay apart.
 */
export const windowKey = (p: WindowPool) =>
  p.capture_kind === "daily" ? `daily|${p.captured_at.slice(0, 10)}`
    : p.capture_kind === "catchup" && p.capture_window ? `catchup|${middleDay(p.capture_window)}|${p.capture_window}`
    : `${p.capture_kind}|${p.cohort_day}`;

export type LaunchWindow = {
  key: string; kind: string; day: string; capturedFrom: string | null;
  launches: number; sampled: number;
  byLaunchpad: Record<string, { launches: number; sampled: number }>;
};

/** Every capture window with launches indexed per launchpad (launchpads only, PumpSwap left out). */
export function launchWindows(pools: WindowPool[]): LaunchWindow[] {
  const map = new Map<string, LaunchWindow>();
  for (const p of pools) {
    if (!isLaunch(p.launchpad)) continue;
    const key = windowKey(p);
    const [kind, day] = key.split("|");
    const w = map.get(key) ?? { key, kind, day, capturedFrom: null, launches: 0, sampled: 0, byLaunchpad: {} };
    const lp = (w.byLaunchpad[p.launchpad] ??= { launches: 0, sampled: 0 });
    lp.sampled += 1;
    lp.launches = Math.max(lp.launches, (p.sample_pages_total ?? 0) * 20);
    if (kind === "daily" && (!w.capturedFrom || p.captured_at < w.capturedFrom)) w.capturedFrom = p.captured_at;
    map.set(key, w);
  }
  for (const w of map.values()) {
    for (const lp of Object.values(w.byLaunchpad)) lp.launches = Math.max(lp.launches, lp.sampled);
    w.launches = Object.values(w.byLaunchpad).reduce((s, x) => s + x.launches, 0);
    w.sampled = Object.values(w.byLaunchpad).reduce((s, x) => s + x.sampled, 0);
  }
  return [...map.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.kind < b.kind ? -1 : 1));
}

/**
 * Weight of each pool (4 December 2026): the pages of its launchpad's window ÷ the pages sampled from them, i.e. the
 * launches one sampled pool stands for under systematic page sampling, times stored ÷ measured pools of the group
 * (pools without minute candles yet are left out, the others stand in for them). PumpSwap pools are weighted the
 * same way among themselves, so a PumpSwap-only number is still per graduation.
 *
 * Pages sampled: a daily window is one per UTC day, so its distinct page numbers count them. A backfill or catch-up
 * run holds several windows that the stored pools cannot tell apart (they are keyed by creation day, which cuts a
 * window at midnight and puts two windows on one day), so the pages come from the sample size (sample.ts) and the
 * window's own page total, which every pool carries.
 *
 * Until 4 December the weight was launches ÷ pools stored in the group. A backfill window cut in two at midnight then
 * gave each part the whole window's launches, and a part with 1 or 2 pools (the rest of the page already stored from an
 * earlier window) weighed hundreds of launches each: one LaunchLab token alone made the 3-day point.
 *
 * `pools` are all stored pools (sampled pages are counted from them); `measured` says which have candles (default all).
 */
export function launchWeights(pools: WindowPool[], measured: (address: string) => boolean = () => true): Map<string, number> {
  const groups = new Map<string, { stored: number; measured: number; total: number; pages: Set<number> }>();
  for (const p of pools) {
    const g = `${windowKey(p)}|${p.launchpad}`;
    const x = groups.get(g) ?? { stored: 0, measured: 0, total: 0, pages: new Set<number>() };
    x.stored += 1;
    if (measured(p.address)) x.measured += 1;
    x.total = Math.max(x.total, p.sample_pages_total ?? 0);
    if (p.sample_page != null) x.pages.add(Number(p.sample_page));
    groups.set(g, x);
  }
  return new Map(pools.filter((p) => measured(p.address)).map((p) => {
    const x = groups.get(`${windowKey(p)}|${p.launchpad}`)!;
    const total = p.sample_pages_total ?? 0;
    /* daily: distinct pages of the day; backfill and catch-up: the sample's pages of this pool's own window */
    const sampled = p.capture_kind === "daily" ? x.pages.size : pagesWanted(p.capture_kind, p.launchpad, total, p.captured_at);
    /* without page numbers (none so far): launches ÷ stored pools, as before */
    const perPool = sampled ? Math.max(1, (p.capture_kind === "daily" ? x.total : total) / sampled) : Math.max(x.total * 20, x.stored) / x.stored;
    return [p.address, perPool * (x.stored / x.measured)];
  }));
}

export type WLife = Lifetime & { w: number };

/** Sampled tokens alive and still observed at t hours: the tokens behind a Kaplan–Meier point at t (the minimum-alive
 * rule, lib/core/best.ts). */
export const aliveAt = (lives: Lifetime[], t: number) => lives.filter((l) => l.everAlive && (l.hours > t || (l.censored && l.hours >= t))).length;

/** Weighted Kaplan–Meier S(t) at each t: deaths and pools at risk counted by weight. atRisk stays a count of pools. */
export function weightedKM(lives: WLife[], at: number[]) {
  const deaths = [...new Set(lives.filter((l) => !l.censored).map((l) => l.hours))].sort((a, b) => a - b);
  const sorted = [...lives].sort((a, b) => a.hours - b.hours);
  /* suffix sums of weight by hours, for "at risk at t" = hours >= t */
  const suffix = new Array(sorted.length + 1).fill(0);
  for (let i = sorted.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + sorted[i].w;
  const firstAtLeast = (t: number) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m].hours < t) lo = m + 1; else hi = m; } return lo; };
  const diedAt = new Map<number, number>();
  for (const l of lives) if (!l.censored) diedAt.set(l.hours, (diedAt.get(l.hours) ?? 0) + l.w);
  const steps: Array<{ t: number; s: number }> = [];
  let s = 1;
  for (const t of deaths) {
    const risk = suffix[firstAtLeast(t)];
    if (risk > 0) s *= 1 - diedAt.get(t)! / risk;
    steps.push({ t, s });
  }
  const sAt = (h: number) => { let v = 1; for (const step of steps) { if (step.t <= h) v = step.s; else break; } return v; };
  return at.map((hours) => ({ hours, survival: sAt(hours), atRisk: lives.filter((l) => l.hours > hours || (l.censored && l.hours >= hours)).length }));
}

/** Weighted Kaplan–Meier quantile: the first time the curve falls to 1 − q (null if it never does). */
export function weightedQuantile(lives: WLife[], q: number): number | null {
  const deaths = [...new Set(lives.filter((l) => !l.censored).map((l) => l.hours))].sort((a, b) => a - b);
  for (const p of weightedKM(lives, deaths)) if (p.survival <= 1 - q) return p.hours;
  return null;
}

/** Wilson 95 % interval for k of n, in percent (the same formula as insights.ts; here to avoid an import cycle). */
function wilson(k: number, n: number) {
  const z = 1.96, p = k / n;
  const centre = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return { low: Math.max(0, centre - half) * 100, high: Math.min(1, centre + half) * 100 };
}

/** Weighted share with a Wilson interval on the effective sample size (Kish: (Σw)² / Σw²). k and n are pool counts. */
export function weightedShare(items: Array<{ x: boolean; w: number }>) {
  const sw = items.reduce((s, i) => s + i.w, 0);
  const sw2 = items.reduce((s, i) => s + i.w * i.w, 0);
  const hit = items.reduce((s, i) => s + (i.x ? i.w : 0), 0);
  const k = items.filter((i) => i.x).length, n = items.length;
  if (!sw) return { k, n, nEff: 0, pct: NaN, low: NaN, high: NaN };
  const p = hit / sw;
  const nEff = (sw * sw) / sw2;
  const ci = wilson(p * nEff, nEff);
  return { k, n, nEff, pct: p * 100, low: ci.low, high: ci.high };
}
