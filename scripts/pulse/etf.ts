import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { openDb, utcDay } from "./db.ts";

/**
 * Solana Pulse side panel: the daily SOL ETF fetch from SoSoValue (US funds). One call for the fund list (new funds show
 * up on their own), one for the daily summary and one per fund for its history: about 11 calls a day. The free plan
 * returns the last 30 days, so every run rewrites that window with SoSoValue's latest numbers, and a missed day (or
 * a few weeks) is filled by the next run.
 *
 * The key (SOSOVALUE_API_KEY in .env) is shared with Coinlee and the plan has 10,000 calls a month, so the job keeps
 * its own ledger (soso_usage) with a hard daily cap (SOSO_DAILY_CALL_LIMIT, default 30). The key is never printed.
 *
 *   npx tsx scripts/pulse/etf.ts
 */
const root = resolve(import.meta.dirname, "../..");
if (existsSync(resolve(root, ".env"))) process.loadEnvFile(resolve(root, ".env"));
const KEY = (process.env.SOSOVALUE_API_KEY ?? "").trim();
if (!KEY) throw new Error("SOSOVALUE_API_KEY is empty: write it into .env (the value is never printed).");

const BASE = "https://openapi.sosovalue.com";
const DAILY_LIMIT = Number(process.env.SOSO_DAILY_CALL_LIMIT ?? 30);
const SPACING_MS = 1_500;

const db = openDb();
const now = new Date().toISOString();
const run = db.prepare("INSERT INTO runs (job, started_at) VALUES ('etf', ?)").run(now);
const bump = db.prepare("INSERT INTO soso_usage (day, calls) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1");
const used = () => (db.prepare("SELECT calls FROM soso_usage WHERE day = ?").get(utcDay()) as { calls?: number } | undefined)?.calls ?? 0;
let calls = 0;
let lastAt = 0;

type Row = Record<string, unknown>;
const num = (value: unknown) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));

/** One GET; the payload's list (SoSoValue wraps it as { code, data }), or an error with status and message. */
async function soso(path: string): Promise<Row[]> {
  if (used() + 1 > DAILY_LIMIT) throw new Error(`SoSoValue daily cap reached (${used()} of ${DAILY_LIMIT})`);
  const wait = lastAt + SPACING_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastAt = Date.now();
  bump.run(utcDay());
  calls += 1;
  const response = await fetch(BASE + path, { headers: { accept: "application/json", "x-soso-api-key": KEY }, signal: AbortSignal.timeout(30_000) });
  const body = (await response.json().catch(() => null)) as { code?: number; message?: string; data?: unknown } | null;
  if (!response.ok || !body || (body.code !== undefined && body.code !== 0)) {
    throw new Error(`${response.status} ${path}: ${body?.code ?? ""} ${body?.message ?? ""}`.trim());
  }
  const data = body.data;
  if (Array.isArray(data)) return data as Row[];
  if (data && typeof data === "object") for (const value of Object.values(data)) if (Array.isArray(value)) return value as Row[];
  return [];
}

let note = "";
try {
  const funds = await soso("/openapi/v1/etfs?symbol=SOL&country_code=US");
  const upsertFund = db.prepare(`INSERT INTO etf_funds (ticker, name, exchange, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(ticker) DO UPDATE SET name = excluded.name, exchange = excluded.exchange, last_seen = excluded.last_seen`);
  for (const fund of funds) upsertFund.run(String(fund.ticker), String(fund.name ?? ""), String(fund.exchange ?? ""), utcDay(), utcDay());

  const summary = await soso("/openapi/v1/etfs/summary-history?symbol=SOL&country_code=US&limit=30");
  const upsertSummary = db.prepare(`INSERT INTO etf_summary_days (date, total_net_inflow, total_net_assets, total_value_traded, cum_net_inflow, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET total_net_inflow = excluded.total_net_inflow, total_net_assets = excluded.total_net_assets,
    total_value_traded = excluded.total_value_traded, cum_net_inflow = excluded.cum_net_inflow, fetched_at = excluded.fetched_at`);
  for (const row of summary) {
    upsertSummary.run(String(row.date), num(row.total_net_inflow), num(row.total_net_assets), num(row.total_value_traded), num(row.cum_net_inflow), now);
  }

  const upsertDay = db.prepare(`INSERT INTO etf_fund_days (ticker, date, net_inflow, net_assets, value_traded, volume, prem_dsc, cum_inflow, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(ticker, date) DO UPDATE SET net_inflow = excluded.net_inflow, net_assets = excluded.net_assets,
    value_traded = excluded.value_traded, volume = excluded.volume, prem_dsc = excluded.prem_dsc, cum_inflow = excluded.cum_inflow, fetched_at = excluded.fetched_at`);
  const failed: string[] = [];
  let days = 0;
  for (const fund of funds) {
    const ticker = String(fund.ticker);
    try {
      for (const row of await soso(`/openapi/v1/etfs/${encodeURIComponent(ticker)}/history`)) {
        upsertDay.run(ticker, String(row.date), num(row.net_inflow), num(row.net_assets), num(row.value_traded), num(row.volume), num(row.prem_dsc), num(row.cum_inflow), now);
        days += 1;
      }
    } catch (error) {
      failed.push(`${ticker} (${(error as Error).message})`);
    }
  }
  note = `funds=${funds.length} summary_days=${summary.length} fund_days=${days}${failed.length ? ` failed: ${failed.join("; ")}` : ""}`;
} catch (error) {
  note = `stopped: ${(error as Error).message}`;
  process.exitCode = 1;
} finally {
  db.prepare("UPDATE runs SET finished_at = ?, calls = ?, note = ? WHERE id = ?").run(new Date().toISOString(), calls, note, run.lastInsertRowid);
  console.log(`etf: ${calls} calls (${used()} of ${DAILY_LIMIT} today) ${note}`);
  db.close();
}
