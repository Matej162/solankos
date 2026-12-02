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

/** --definition default|strict from the command line (default: default). */
export function definitionFromArgs(args = process.argv.slice(2)): Definition {
  const name = args.includes("--definition") ? args[args.indexOf("--definition") + 1] : "default";
  const definition = DEFINITIONS[name as keyof typeof DEFINITIONS];
  if (!definition) throw new Error(`unknown --definition ${name} (default | strict)`);
  return definition;
}

/** A 24-hour window from a snapshot: alive when all three thresholds hold. */
export const aliveBySnapshot = (definition: Definition, window: { volume: number; trades: number; buyers: number }) =>
  window.volume >= definition.minVolumeUsd && window.trades >= definition.minTrades && window.buyers >= definition.minBuyers;
