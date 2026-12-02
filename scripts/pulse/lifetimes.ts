import type { DatabaseSync } from "node:sqlite";
import { BudgetExhausted, meter } from "./budget.ts";
import { cg } from "../cg.ts";
import { openDb } from "./db.ts";
import { DEFINITIONS, type Definition } from "./definitions.ts";

/**
 * Time of death from minute OHLCV. GeckoTerminal returns only minutes that had a trade, newest first, up to 1,000 a
 * call (paged with before_timestamp); a dead pool's whole life is usually one call. The candles of the launch pool and,
 * for a graduated token, of the pool it moved to are stored in ohlcv_minutes, so both definitions (and any other
 * threshold) are computed from the same data without new calls.
 *
 * Last real trade: the end of the latest 24-hour window (ending on a traded minute) that meets the definition, with
 * active minutes as a lower bound for trades; buyers are not visible in OHLCV (see definitions.ts). Lifetime = last
 * real trade − creation, 0 when no window ever qualifies. A pool whose last 24 hours (up to the fetch) still qualify is
 * alive: censored at its age.
 *
 *   npx tsx scripts/pulse/lifetimes.ts [--reserve 1500] [--max-pages 4]   fetch what is missing (budgeted, resumable)
 */

export type Minute = { t: number; volume: number };
export type Lifetime = { hours: number; censored: boolean; everAlive: boolean };

export function ensureLifetimeTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ohlcv_minutes (
      address TEXT NOT NULL,                -- the sampled launch pool (candles of its migrated pool are added to it)
      t INTEGER NOT NULL,                   -- minute start, unix seconds
      volume REAL NOT NULL,
      PRIMARY KEY (address, t)
    );
    CREATE TABLE IF NOT EXISTS lifetime_fetch (
      address TEXT PRIMARY KEY,
      pools TEXT NOT NULL,                  -- the pools read, comma separated
      observed_at TEXT NOT NULL,
      complete INTEGER NOT NULL,            -- 1 when every pool's history reached its first trade
      pages INTEGER NOT NULL
    );
  `);
}

/** Lifetime of one pool under a definition, from its traded minutes (any order). */
export function lifetime(minutes: Minute[], createdAt: number, observedAt: number, definition: Definition): Lifetime {
  const sorted = [...minutes].sort((a, b) => a.t - b.t);
  let start = 0;
  let volume = 0;
  let lastReal = -1;
  for (let end = 0; end < sorted.length; end += 1) {
    volume += sorted[end].volume;
    while (sorted[start].t <= sorted[end].t - 86_400) volume -= sorted[start++].volume;
    if (volume >= definition.minVolumeUsd && end - start + 1 >= definition.minTrades) lastReal = sorted[end].t + 60;
  }
  const recent = sorted.filter((minute) => minute.t > observedAt - 86_400);
  const aliveNow = recent.reduce((sum, minute) => sum + minute.volume, 0) >= definition.minVolumeUsd && recent.length >= definition.minTrades;
  if (aliveNow) return { hours: (observedAt - createdAt) / 3_600, censored: true, everAlive: true };
  return { hours: lastReal < 0 ? 0 : Math.max(0, (lastReal - createdAt) / 3_600), censored: false, everAlive: lastReal >= 0 };
}

async function fetchPool(pool: string, maxPages: number): Promise<{ minutes: Minute[]; complete: boolean; pages: number }> {
  const minutes: Minute[] = [];
  let before: number | undefined;
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await cg(`/onchain/networks/solana/pools/${pool}/ohlcv/minute`, { aggregate: 1, limit: 1000, currency: "usd", before_timestamp: before });
    if (result.status !== 200) throw new Error(`ohlcv ${result.status} for ${pool}`);
    const list = ((result.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
    for (const [t, , , , , volume] of list) minutes.push({ t, volume: volume ?? 0 });
    if (list.length < 1000) return { minutes, complete: true, pages: page };
    before = Math.min(...list.map((candle) => candle[0]));
  }
  return { minutes, complete: false, pages: maxPages };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/lifetimes.ts")) {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: number) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
  const db = openDb();
  ensureLifetimeTables(db);
  const left = meter(db, option("--reserve", 1_500));
  const maxPages = option("--max-pages", 4);
  const run = db.prepare("INSERT INTO runs (job, started_at) VALUES ('lifetimes', ?)").run(new Date().toISOString());
  /* The destination pool: from the latest snapshot if refresh saw the graduation, else from Token Info at capture. */
  const due = db.prepare(`SELECT p.address, COALESCE((SELECT s.migrated_pool FROM snapshots s WHERE s.address = p.address AND s.migrated_pool IS NOT NULL ORDER BY s.day DESC LIMIT 1), p.migrated_pool) migrated
    FROM pools p LEFT JOIN lifetime_fetch f ON f.address = p.address
    WHERE f.address IS NULL
       /* read again: younger than 8.5 days, last read over 20 h ago, and a trade in the 24 h before that read */
       OR (julianday(f.observed_at) - julianday(p.created_at) < 8.5 AND julianday('now') - julianday(f.observed_at) > 20.0 / 24
           AND EXISTS (SELECT 1 FROM ohlcv_minutes m WHERE m.address = p.address AND m.t > CAST(strftime('%s', f.observed_at) AS INTEGER) - 86400))
    ORDER BY p.created_at`).all() as Array<{ address: string; migrated: string | null }>;
  const insertMinute = db.prepare("INSERT INTO ohlcv_minutes (address, t, volume) VALUES (?, ?, ?) ON CONFLICT(address, t) DO UPDATE SET volume = volume + excluded.volume");
  const done = db.prepare("INSERT OR REPLACE INTO lifetime_fetch (address, pools, observed_at, complete, pages) VALUES (?, ?, ?, ?, ?)");
  let fetched = 0;
  let note = "";
  try {
    for (const pool of due) {
      if (left() < 2 * maxPages) throw new BudgetExhausted(0);
      const pools = [pool.address, ...(pool.migrated && pool.migrated !== pool.address ? [pool.migrated] : [])];
      const observedAt = new Date().toISOString();
      const reads = [];
      for (const address of pools) reads.push(await fetchPool(address, maxPages));
      db.exec("BEGIN");
      db.prepare("DELETE FROM ohlcv_minutes WHERE address = ?").run(pool.address);
      for (const read of reads) for (const minute of read.minutes) insertMinute.run(pool.address, minute.t, minute.volume);
      done.run(pool.address, pools.join(","), observedAt, reads.every((read) => read.complete) ? 1 : 0, reads.reduce((sum, read) => sum + read.pages, 0));
      db.exec("COMMIT");
      fetched += 1;
      if (fetched % 200 === 0) console.log(`lifetimes: ${fetched} of ${due.length}`);
    }
    note = `pools=${fetched} of ${due.length}`;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    note = `stopped after ${fetched} of ${due.length}: ${(error as Error).message}`;
  }
  db.prepare("UPDATE runs SET finished_at = ?, note = ? WHERE id = ?").run(new Date().toISOString(), note, run.lastInsertRowid);
  console.log(`lifetimes: ${note}; calls left today ${left()}`);
  db.close();
}

export { DEFINITIONS };
