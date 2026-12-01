import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Solana Pulse storage: one SQLite file in data/ (git-ignored), through Node's built-in node:sqlite (no native module to
 * build). Everything the survival curves need is kept as it was read, with the time it was read:
 *
 *   pools       one row per sampled pool: launchpad, creation time, how it was sampled, and its token's properties as
 *               read at capture (Token Info), flagged whether that read was near birth (daily capture) or days later
 *               (the one-off backfill of the last 7 days);
 *   snapshots   one row per pool per refresh: 24h trades, buyers, sellers, volume, liquidity, curve progress;
 *   activity    per pool per day since creation, rebuilt from hourly OHLCV (backfill): volume and hours with trades;
 *   usage       calls per UTC day, the budget's ledger (the key is shared with Coinlee).
 */

export const DATA_DIR = resolve(import.meta.dirname, "../../data");
mkdirSync(DATA_DIR, { recursive: true });

export function openDb(file = resolve(DATA_DIR, "pulse.sqlite")) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS pools (
      address TEXT PRIMARY KEY,
      token_address TEXT NOT NULL,
      launchpad TEXT NOT NULL,
      name TEXT,
      created_at TEXT NOT NULL,
      cohort_day TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      capture_kind TEXT NOT NULL,          -- 'daily' (near birth) | 'backfill' (1-7 days old at capture)
      age_hours_at_capture REAL,
      sample_page INTEGER,
      sample_pages_total INTEGER,
      info_status INTEGER,
      gt_score REAL,
      gt_details TEXT,
      mint_authority TEXT,
      freeze_authority TEXT,
      top10_pct REAL,
      holders_count INTEGER,
      dev_holding_pct REAL,
      has_developer INTEGER,
      curve_pct REAL,
      curve_completed INTEGER,
      migrated_pool TEXT,
      is_nsfw INTEGER,
      categories TEXT,
      initial_reserve_usd REAL,
      initial_fdv_usd REAL,
      tracking INTEGER NOT NULL DEFAULT 1  -- 0 after day 22: no longer refreshed
    );
    CREATE INDEX IF NOT EXISTS pools_cohort ON pools (launchpad, cohort_day);
    CREATE TABLE IF NOT EXISTS snapshots (
      address TEXT NOT NULL,
      taken_at TEXT NOT NULL,
      day TEXT NOT NULL,
      age_hours REAL NOT NULL,
      reserve_usd REAL, fdv_usd REAL, price_usd REAL,
      volume_h24 REAL, buys_h24 INTEGER, sells_h24 INTEGER, buyers_h24 INTEGER, sellers_h24 INTEGER,
      curve_pct REAL, curve_completed INTEGER, migrated_pool TEXT,
      missing INTEGER NOT NULL DEFAULT 0,  -- 1 when the pool did not come back from pools/multi
      PRIMARY KEY (address, day)
    );
    CREATE TABLE IF NOT EXISTS activity (
      address TEXT NOT NULL,
      day_index INTEGER NOT NULL,           -- 0 = the first 24 hours after creation
      volume_usd REAL NOT NULL,
      active_hours INTEGER NOT NULL,
      fetched_at TEXT NOT NULL,
      PRIMARY KEY (address, day_index)
    );
    CREATE TABLE IF NOT EXISTS usage (
      day TEXT PRIMARY KEY,
      calls INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, calls INTEGER, note TEXT
    );
    -- SOL ETF side panel (SoSoValue, free plan: the last 30 days per call, so each day's fetch overwrites the window
    -- with SoSoValue's latest version). Values are stored as read; etf-panel.ts decides what is "not published".
    CREATE TABLE IF NOT EXISTS etf_funds (
      ticker TEXT PRIMARY KEY, name TEXT, exchange TEXT, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS etf_fund_days (
      ticker TEXT NOT NULL, date TEXT NOT NULL,
      net_inflow REAL, net_assets REAL, value_traded REAL, volume REAL, prem_dsc REAL,
      cum_inflow REAL,                      -- kept for checks only, not shown
      fetched_at TEXT NOT NULL,
      PRIMARY KEY (ticker, date)
    );
    CREATE TABLE IF NOT EXISTS etf_summary_days (
      date TEXT PRIMARY KEY,
      total_net_inflow REAL, total_net_assets REAL, total_value_traded REAL,
      cum_net_inflow REAL,                  -- kept for checks only, not shown
      fetched_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS soso_usage (
      day TEXT PRIMARY KEY,
      calls INTEGER NOT NULL DEFAULT 0
    );
  `);
  /* Added after the first capture (1 December 2026): the shortest window with a trade, from pools/multi's per-window counts. */
  const columns = (db.prepare("PRAGMA table_info(snapshots)").all() as Array<{ name: string }>).map((column) => column.name);
  if (!columns.includes("last_trade_within")) db.exec("ALTER TABLE snapshots ADD COLUMN last_trade_within TEXT");
  if (!columns.includes("source_pool")) db.exec("ALTER TABLE snapshots ADD COLUMN source_pool TEXT");
  const poolColumns = (db.prepare("PRAGMA table_info(pools)").all() as Array<{ name: string }>).map((column) => column.name);
  if (!poolColumns.includes("graduated_activity_at")) db.exec("ALTER TABLE pools ADD COLUMN graduated_activity_at TEXT");
  return db;
}

export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);
