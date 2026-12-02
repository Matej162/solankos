export { DEFINITIONS, type Definition } from "../../lib/core/survival-rules.ts";
import { DEFINITIONS, type Definition } from "../../lib/core/survival-rules.ts";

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
