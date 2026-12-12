import { callCount, cg } from "../cg.ts";
import { BudgetExhausted, meter } from "./budget.ts";
import { finishRun, openDb, startRun, utcDay } from "./db.ts";
import { updateAll } from "./store.ts";

/**
 * Daily market snapshot for the Overview, because CoinGecko keeps no history for these (RESEARCH.md 9.9). Two calls:
 *
 *   /coins/categories                      market cap, 24 h change and volume of the Solana categories below
 *   /onchain/…/solana/tokens/multi/{mints} supply of USDC and USDT on Solana (SPL mint supply, not the global market
 *                                          cap the same response also carries)
 *
 * Stored long, one row per day and key, in market_snapshots; `reconstructed` is 0 here and 1 for history rebuilt later
 * from today's top coins, which the app must always label. Dominance (Method page): meme = Solana meme coins / SOL
 * market cap; stablecoin = USDC + USDT supply on Solana / SOL market cap. SOL's market cap is not stored here: the app
 * takes it from /coins/solana/market_chart (hourly for 90 days) at the hour of taken_at. (wSOL's on-chain market cap is
 * only the wrapped supply, about 1 B$, not SOL's.)
 *
 *   npx tsx scripts/pulse/market.ts
 */
export const CATEGORIES = ["solana-meme-coins", "pump-fun", "letsbonk-fun-ecosystem", "bagsapp-ecosystem", "believe-app-ecosystem"];
export const MINTS: Record<string, string> = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
};

const db = await openDb();
const left = await meter(db, 0);
const runId = await startRun(db, "market");
const day = utcDay();
const takenAt = new Date().toISOString();
const rows: unknown[][] = [];
const put = (key: string, value: unknown, source: string) => {
  const number = value === null || value === undefined || value === "" ? null : Number(value);
  if (number !== null && Number.isFinite(number)) rows.push([day, key, number, source, takenAt, 0]);
};
let note = "";
const COLUMNS = ["day", "key", "value", "source", "taken_at", "reconstructed"];
/* 12 December 2026 (after 11 December, when tokens/multi timed out and nothing was kept): whatever was read is stored,
 * even when the second call fails; that call gets 60 s an attempt instead of 30 s. No extra call. */
const store = async () => { if (rows.length) await db.insertMany("market_snapshots", COLUMNS, rows, updateAll(COLUMNS, ["day", "key"])); };
try {
  const categories = await cg("/coins/categories");
  if (categories.status !== 200) throw new Error(`categories ${categories.status}`);
  for (const c of (categories.body as Array<Record<string, any>>).filter((c) => CATEGORIES.includes(c.id))) {
    put(`category:${c.id}:market_cap`, c.market_cap, "coins/categories");
    put(`category:${c.id}:change_24h`, c.market_cap_change_24h, "coins/categories");
    put(`category:${c.id}:volume_24h`, c.volume_24h, "coins/categories");
  }
  const tokens = await cg(`/onchain/networks/solana/tokens/multi/${Object.values(MINTS).join(",")}`, {}, undefined, 60_000);
  if (tokens.status !== 200) throw new Error(`tokens/multi ${tokens.status}`);
  const byMint = new Map(((tokens.body as { data?: Array<{ attributes: Record<string, any> }> }).data ?? []).map((t) => [t.attributes.address, t.attributes]));
  for (const symbol of ["USDC", "USDT"]) {
    const a = byMint.get(MINTS[symbol]);
    if (a) put(`stable:${symbol}:supply_solana`, a.normalized_total_supply ?? Number(a.total_supply) / 10 ** Number(a.decimals), "onchain tokens/multi");
  }
  await store();
  note = `values=${rows.length}`;
} catch (error) {
  note = `stopped: ${(error as Error).message}`;
  /* keep the values read before the failure (the categories when tokens/multi fails) */
  try { await store(); if (rows.length) note += ` · kept ${rows.length} values read before`; } catch (e) { note += ` · could not keep them: ${(e as Error).message}`; }
  if (!(error instanceof BudgetExhausted)) process.exitCode = 1;
}
await finishRun(db, runId, callCount(), note);
console.log(`market: ${note} · calls ${callCount()} · left today ${left()}`);
for (const row of rows) console.log(`  ${String(row[1]).padEnd(44)} ${Number(row[2]).toLocaleString("en-US", { maximumFractionDigits: 4 })}`);
await db.close();
