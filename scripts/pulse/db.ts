import { openStore, type Store } from "./store.ts";

export { DATA_DIR } from "./store.ts";
export type { Store } from "./store.ts";

/**
 * Solana Pulse schema, for SQLite (local) and Postgres (cloud); see store.ts. Everything the survival curves need is
 * kept as it was read, with the time it was read:
 *
 *   pools            one row per sampled pool: launchpad, creation time, how it was sampled, and its token's properties
 *                    as read at capture (Token Info), flagged whether that read was near birth (daily capture) or days
 *                    later (the one-off backfill of the last 7 days);
 *   snapshots        one row per pool per refresh: 24h trades, buyers, sellers, volume, liquidity, curve progress;
 *   activity         per pool per day since creation, rebuilt from hourly OHLCV (backfill): volume and trading hours;
 *   ohlcv_minutes    traded minutes of the launch pool and, for a graduated token, of the pool it moved to (lifetimes);
 *   lifetime_fetch   when and how completely those minutes were read;
 *   graduations      the pool a graduated token moved to: DEX, creation time, liquidity and 24h trades when read;
 *   etf_*            SOL ETF side panel (SoSoValue);
 *   usage, soso_usage, runs   calls per UTC day (the budgets' ledgers; keys shared with Coinlee) and job runs.
 *
 * Types are written for SQLite; for Postgres REAL becomes DOUBLE PRECISION (REAL there is 4 bytes) and the run id an
 * identity column. Timestamps are ISO 8601 text in both, so they compare as strings.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS pools (
    address TEXT PRIMARY KEY,
    token_address TEXT NOT NULL,
    launchpad TEXT NOT NULL,
    name TEXT,
    created_at TEXT NOT NULL,
    cohort_day TEXT NOT NULL,
    captured_at TEXT NOT NULL,
    capture_kind TEXT NOT NULL,          -- 'daily' (near birth) | 'backfill' (1-7 days old at capture) | 'catchup'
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
    tracking INTEGER NOT NULL DEFAULT 1, -- 0 after day 22: no longer refreshed
    graduated_activity_at TEXT,
    token_name TEXT, token_symbol TEXT, token_description TEXT  -- from Token Info at capture (from 2 December 2026), for themes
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
    last_trade_within TEXT,
    source_pool TEXT,
    PRIMARY KEY (address, day)
  );
  CREATE TABLE IF NOT EXISTS activity (
    address TEXT NOT NULL,
    day_index INTEGER NOT NULL,          -- 0 = the first 24 hours after creation
    volume_usd REAL NOT NULL,
    active_hours INTEGER NOT NULL,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (address, day_index)
  );
  CREATE TABLE IF NOT EXISTS ohlcv_minutes (
    address TEXT NOT NULL,               -- the sampled launch pool (candles of its migrated pool are added to it)
    t INTEGER NOT NULL,                  -- minute start, unix seconds
    volume REAL NOT NULL,
    open REAL, high REAL, close REAL,    -- USD price of the token that minute (from 2 December 2026; the pool with more volume)
    PRIMARY KEY (address, t)
  );
  CREATE TABLE IF NOT EXISTS lifetime_fetch (
    address TEXT PRIMARY KEY,
    pools TEXT NOT NULL,                 -- the pools read, comma separated
    observed_at TEXT NOT NULL,
    complete INTEGER NOT NULL,           -- 1 when every pool's history reached its first trade
    pages INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS graduations (
    address TEXT PRIMARY KEY,            -- the sampled launch pool
    migrated_pool TEXT NOT NULL,
    migrated_dex TEXT,
    migrated_created_at TEXT,
    reserve_usd REAL,                    -- the migrated pool's liquidity when read (no history exists)
    tx_h24 INTEGER, volume_h24 REAL,
    read_at TEXT NOT NULL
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
    cum_inflow REAL,                     -- kept for checks only, not shown
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (ticker, date)
  );
  CREATE TABLE IF NOT EXISTS etf_summary_days (
    date TEXT PRIMARY KEY,
    total_net_inflow REAL, total_net_assets REAL, total_value_traded REAL,
    cum_net_inflow REAL,                 -- kept for checks only, not shown
    fetched_at TEXT NOT NULL
  );
  -- Daily market snapshot (market.ts): CoinGecko keeps no history for categories or per-chain stablecoin supply.
  CREATE TABLE IF NOT EXISTS market_snapshots (
    day TEXT NOT NULL,
    key TEXT NOT NULL,                   -- e.g. category:solana-meme-coins:market_cap, stable:USDC:supply_solana
    value REAL NOT NULL,
    source TEXT NOT NULL,
    taken_at TEXT NOT NULL,
    reconstructed INTEGER NOT NULL DEFAULT 0, -- 1 = rebuilt later from today's top coins: always labelled in the app
    PRIMARY KEY (day, key)
  );
  -- The app's precomputed data (cache.ts): one JSON payload per key, rewritten after each daily run.
  CREATE TABLE IF NOT EXISTS workspace_cache (
    key TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    computed_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS soso_usage (
    day TEXT PRIMARY KEY,
    calls INTEGER NOT NULL DEFAULT 0
  );
`;

/** Every table, in an order that copies cleanly (migrate-to-postgres.ts). */
export const TABLES = ["pools", "snapshots", "activity", "ohlcv_minutes", "lifetime_fetch", "graduations", "usage", "runs", "etf_funds", "etf_fund_days", "etf_summary_days", "soso_usage", "market_snapshots", "workspace_cache"];

export const schemaFor = (dialect: Store["dialect"]) =>
  dialect === "sqlite"
    ? SCHEMA
    : SCHEMA.replace(/\bREAL\b/g, "DOUBLE PRECISION").replace("id INTEGER PRIMARY KEY AUTOINCREMENT", "id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY");

/**
 * Socials from Token Info at capture (from 7 December 2026, no extra call): websites is a JSON array ("[]" when none),
 * the rest the handle or link, or NULL. websites IS NULL means the read happened before these columns existed.
 */
export const SOCIAL_COLUMNS = ["websites", "twitter_handle", "telegram_handle", "discord_url"] as const;

export async function openDb(url?: string): Promise<Store> {
  const store = await openStore(url);
  await store.exec(schemaFor(store.dialect));
  if (store.dialect === "sqlite") {
    /* Columns added to the local file after its first capture (1 December 2026); Postgres gets them from the schema. */
    const add = async (table: string, column: string, type: string) => {
      const columns = (await store.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name);
      if (!columns.includes(column)) await store.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    };
    await add("snapshots", "last_trade_within", "TEXT");
    await add("snapshots", "source_pool", "TEXT");
    await add("pools", "graduated_activity_at", "TEXT");
    for (const column of ["open", "high", "close"]) await add("ohlcv_minutes", column, "REAL");
    for (const column of ["token_name", "token_symbol", "token_description", "token_image"]) await add("pools", column, "TEXT");
    for (const column of SOCIAL_COLUMNS) await add("pools", column, "TEXT");
    await add("pools", "capture_window", "TEXT");
  } else {
    /* Added after the move to Postgres (2 December 2026). */
    await store.exec("ALTER TABLE ohlcv_minutes ADD COLUMN IF NOT EXISTS open DOUBLE PRECISION, ADD COLUMN IF NOT EXISTS high DOUBLE PRECISION, ADD COLUMN IF NOT EXISTS close DOUBLE PRECISION");
    await store.exec("ALTER TABLE pools ADD COLUMN IF NOT EXISTS token_name TEXT, ADD COLUMN IF NOT EXISTS token_symbol TEXT, ADD COLUMN IF NOT EXISTS token_description TEXT");
    /* the token's logo from the Token Info read the capture already makes (5 December 2026) */
    await store.exec("ALTER TABLE pools ADD COLUMN IF NOT EXISTS token_image TEXT");
    /* the token's links from the same Token Info read (7 December 2026): socials at launch on Odds */
    await store.exec(`ALTER TABLE pools ${SOCIAL_COLUMNS.map((c) => `ADD COLUMN IF NOT EXISTS ${c} TEXT`).join(", ")}`);
    /* the capture window in absolute time, "<from>/<to>" (windows.ts, 8 December 2026); NULL before that */
    await store.exec("ALTER TABLE pools ADD COLUMN IF NOT EXISTS capture_window TEXT");
  }
  return store;
}

export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

/** A new row in runs; returns its id. */
export async function startRun(db: Store, job: string, note: string | null = null): Promise<number> {
  const row = await db.get<{ id: number }>("INSERT INTO runs (job, started_at, note) VALUES (?, ?, ?) RETURNING id", [job, new Date().toISOString(), note]);
  return Number(row!.id);
}

export async function finishRun(db: Store, id: number, calls: number | null, note?: string | null) {
  const { meterFlush } = await import("./budget.ts");
  await meterFlush();
  if (note === undefined) await db.run("UPDATE runs SET finished_at = ?, calls = ? WHERE id = ?", [new Date().toISOString(), calls, id]);
  else await db.run("UPDATE runs SET finished_at = ?, calls = ?, note = ? WHERE id = ?", [new Date().toISOString(), calls, note, id]);
}
