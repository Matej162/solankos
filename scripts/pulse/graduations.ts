import { callCount, cg } from "../cg.ts";
import { BudgetExhausted, meter } from "./budget.ts";
import { finishRun, openDb, startRun } from "./db.ts";
import { updateAll } from "./store.ts";

/**
 * The pool each graduated token moved to: its DEX, creation time (= the graduation), liquidity and 24h trades when
 * first read. 30 pools a call (pools/multi), only graduations not read yet. Liquidity over time comes from the daily
 * snapshots, which read the destination pool (refresh.ts).
 *
 *   npx tsx scripts/pulse/graduations.ts [--reserve 0]
 */
const args = process.argv.slice(2);
const db = await openDb();
const left = await meter(db, args.includes("--reserve") ? Number(args[args.indexOf("--reserve") + 1]) : 0);
const runId = await startRun(db, "graduations");
const due = await db.all<{ address: string; migrated: string }>(
  `SELECT p.address, COALESCE((SELECT s.migrated_pool FROM snapshots s WHERE s.address = p.address AND s.migrated_pool IS NOT NULL ORDER BY s.day DESC LIMIT 1), p.migrated_pool) AS migrated
   FROM pools p WHERE p.migrated_pool IS NOT NULL AND p.migrated_pool != p.address AND NOT EXISTS (SELECT 1 FROM graduations g WHERE g.address = p.address)`
);
const COLUMNS = ["address", "migrated_pool", "migrated_dex", "migrated_created_at", "reserve_usd", "tx_h24", "volume_h24", "read_at"];
const num = (value: unknown) => (value == null || value === "" ? null : Number(value));
let written = 0;
let note = "";
try {
  for (let i = 0; i < due.length; i += 30) {
    const batch = due.slice(i, i + 30);
    const result = await cg(`/onchain/networks/solana/pools/multi/${batch.map((pool) => pool.migrated).join(",")}`, { include: "dex" });
    if (result.status !== 200) throw new Error(`pools/multi ${result.status}`);
    const byAddress = new Map<string, { attributes: Record<string, any>; relationships?: Record<string, any> }>();
    for (const row of ((result.body as { data?: any[] }).data ?? [])) byAddress.set(String(row.attributes.address), row);
    const now = new Date().toISOString();
    const rows = batch.map((pool) => {
      const row = byAddress.get(pool.migrated);
      const a = row?.attributes ?? {};
      const h24 = a.transactions?.h24 ?? {};
      return [pool.address, pool.migrated, row?.relationships?.dex?.data?.id ?? null, a.pool_created_at ?? null, num(a.reserve_in_usd),
        row ? Number(h24.buys ?? 0) + Number(h24.sells ?? 0) : null, num(a.volume_usd?.h24), now];
    });
    written += await db.insertMany("graduations", COLUMNS, rows, updateAll(COLUMNS, ["address"]));
  }
  note = `graduations=${written} of ${due.length}`;
} catch (error) {
  note = `stopped after ${written} of ${due.length}: ${(error as Error).message}`;
  if (!(error instanceof BudgetExhausted)) process.exitCode = 1;
}
await finishRun(db, runId, callCount(), note);
console.log(`graduations: ${note} · left today ${left()}`);
await db.close();
