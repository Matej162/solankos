/**
 * The survival rules, shared by the daily jobs (scripts/pulse) and the app (Token report): the two definitions and
 * the lifetime of a pool from its traded minutes. One source, so a live token report measures exactly what the
 * curves measure. No imports: safe in Node scripts and in the Next.js server.
 */
/**
 * "Survived on day N" (Matej, 2 December 2026): in the 24 hours of day N after creation, the pool (for a graduated token,
 * the pool it moved to; curve liquidity never counts) has at least minVolumeUsd of volume, minTrades trades and
 * minBuyers different buyers. `default` is the definition the app shows; `strict` is there to show the curves are
 * robust to the thresholds.
 *
 * What each source can check:
 *   snapshots (refresh, pools/multi h24)   volume, trades, buyers: all three
 *   minute OHLCV (lifetimes.ts)            volume, and active minutes as a lower bound for trades (a minute with a
 *                                          candle has at least one trade); buyers are not visible
 *   hourly OHLCV (backfill activity)       volume, and active hours (status.ts --min-hours)
 */
export type Definition = { name: string; minVolumeUsd: number; minTrades: number; minBuyers: number };

export const DEFINITIONS: Record<"default" | "strict", Definition> = {
  default: { name: "default", minVolumeUsd: 500, minTrades: 10, minBuyers: 3 },
  strict: { name: "strict", minVolumeUsd: 5_000, minTrades: 25, minBuyers: 10 },
};


export type Minute = { t: number; volume: number; open?: number | null; high?: number | null; close?: number | null };
export type Lifetime = { hours: number; censored: boolean; everAlive: boolean };

/** A trade counts as real only while trading still runs at 1/24 of the daily volume threshold an hour (2 December
 * 2026): without it, a burst followed by dust trades kept a pool "alive" for up to 24 hours (85 of 91 deaths at
 * 12–24 h had under 125 $ in their last 6 hours). */
export const HOURLY_RATE_SHARE = 1 / 24;
/** A pool is alive at its last read (censored) if its last real trade was within this many hours of the read. */
export const ALIVE_AT_READ_HOURS = 6;
/** Minute candles are read again (6 December 2026) for every pool younger than this, for every pool alive under the
 * default definition at its last read, and for this share of the dead ones (a different draw each day, to measure how
 * often a dead pool comes back). Rule in scripts/pulse/lifetimes.ts. */
export const YOUNG_HOURS = 48;
export const DEAD_CHECK_SHARE = 0.05;

/** Lifetime of one pool under a definition, from its traded minutes (any order). */
export function lifetime(minutes: Minute[], createdAt: number, observedAt: number, definition: Definition): Lifetime {
  const sorted = [...minutes].sort((a, b) => a.t - b.t);
  const hourly = definition.minVolumeUsd * HOURLY_RATE_SHARE;
  let start = 0;
  let startHour = 0;
  let volume = 0;
  let volumeHour = 0;
  let lastReal = -1;
  for (let end = 0; end < sorted.length; end += 1) {
    volume += sorted[end].volume;
    volumeHour += sorted[end].volume;
    while (sorted[start].t <= sorted[end].t - 86_400) volume -= sorted[start++].volume;
    while (sorted[startHour].t <= sorted[end].t - 3_600) volumeHour -= sorted[startHour++].volume;
    if (volume >= definition.minVolumeUsd && end - start + 1 >= definition.minTrades && volumeHour >= hourly) lastReal = sorted[end].t + 60;
  }
  if (lastReal >= 0 && lastReal >= observedAt - ALIVE_AT_READ_HOURS * 3_600) {
    return { hours: (observedAt - createdAt) / 3_600, censored: true, everAlive: true };
  }
  return { hours: lastReal < 0 ? 0 : Math.max(0, (lastReal - createdAt) / 3_600), censored: false, everAlive: lastReal >= 0 };
}
