import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { finishRun, openDb, startRun, utcDay } from "./db.ts";
import { updateAll } from "./store.ts";

/**
 * Solana Pulse side panel: the daily SOL ETF fetch from SoSoValue (US funds). One call for the fund list (new funds show
 * up on their own), one for the daily summary and one per fund for its history: about 11 calls a day. The free plan
 * returns the last 30 days, so every run rewrites that window with SoSoValue's latest numbers, and a missed day (or
 * a few weeks) is filled by the next run.
 *
 * The key (SOSOVALUE_API_KEY in .env) is shared with Coinlee. Documented limits (SoSoValue API docs, Rate Limit, read
 * 7 December 2026): 100,000 requests a month and 20 a minute per key. The job keeps its own ledger (soso_usage) with a
 * hard daily cap (SOSO_DAILY_CALL_LIMIT, default 30) and spaces calls 3.1 s apart (at most 20 a minute, even alone on
 * the key). The key is never printed.
 *
 *   npx tsx scripts/pulse/etf.ts
 */
const root = resolve(import.meta.dirname, "../..");
if (existsSync(resolve(root, ".env"))) process.loadEnvFile(resolve(root, ".env"));
const KEY = (process.env.SOSOVALUE_API_KEY ?? "").trim();
if (!KEY) throw new Error("SOSOVALUE_API_KEY is empty: write it into .env (the value is never printed).");

const BASE = "https://openapi.sosovalue.com";
const DAILY_LIMIT = Number(process.env.SOSO_DAILY_CALL_LIMIT ?? 30);
const SPACING_MS = 3_100; // ≤ 20 calls a minute (documented limit, 7 December 2026)

const db = await openDb();
const now = new Date().toISOString();
/* SoSoValue publishes once a day, but not all at once (8 December 2026: a fetch at 08:25 UTC had all 9 funds for 7 Dec
 * and no summary row yet; the 18:17 run was then skipped as "already fetched today" and the page stayed on 4 Dec). So a
 * run fetches again unless a fetch finished within REFETCH_HOURS, and at most MAX_FETCHES_A_DAY times a UTC day (11
 * calls each, under the 30-call cap). */
const REFETCH_HOURS = 6;
const MAX_FETCHES_A_DAY = 2;
const fetches = await db.all<{ finished_at: string }>("SELECT finished_at FROM runs WHERE job = 'etf' AND started_at >= ? AND finished_at IS NOT NULL AND note NOT LIKE 'stopped%' ORDER BY finished_at", [utcDay() + "T00:00:00"]);
const lastFetch = fetches.at(-1)?.finished_at;
const recent = lastFetch && Date.now() - Date.parse(lastFetch) < REFETCH_HOURS * 3_600_000;
if (recent || fetches.length >= MAX_FETCHES_A_DAY) {
  console.log(`etf: ${recent ? `fetched ${((Date.now() - Date.parse(lastFetch!)) / 3_600_000).toFixed(1)} h ago` : `fetched ${fetches.length} times today`}, skipped`);
  await db.close();
  process.exit(0);
}
const runId = await startRun(db, "etf");
const bump = (day: string) => db.run("INSERT INTO soso_usage (day, calls) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET calls = soso_usage.calls + 1", [day]);
const used = async () => Number((await db.get<{ calls: number }>("SELECT calls FROM soso_usage WHERE day = ?", [utcDay()]))?.calls ?? 0);
let calls = 0;
let lastAt = 0;

type Row = Record<string, unknown>;
const num = (value: unknown) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));

/** One GET; the payload's list (SoSoValue wraps it as { code, data }), or an error with status and message. */
async function soso(path: string): Promise<Row[]> {
  const usedNow = await used();
  if (usedNow + 1 > DAILY_LIMIT) throw new Error(`SoSoValue daily cap reached (${usedNow} of ${DAILY_LIMIT})`);
  const wait = lastAt + SPACING_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastAt = Date.now();
  await bump(utcDay());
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
  await db.insertMany("etf_funds", ["ticker", "name", "exchange", "first_seen", "last_seen"], funds.map((fund) => [String(fund.ticker), String(fund.name ?? ""), String(fund.exchange ?? ""), utcDay(), utcDay()]),
    "ON CONFLICT (ticker) DO UPDATE SET name = excluded.name, exchange = excluded.exchange, last_seen = excluded.last_seen");

  const summary = await soso("/openapi/v1/etfs/summary-history?symbol=SOL&country_code=US&limit=30");
  const SUMMARY_COLUMNS = ["date", "total_net_inflow", "total_net_assets", "total_value_traded", "cum_net_inflow", "fetched_at"];
  await db.insertMany("etf_summary_days", SUMMARY_COLUMNS,
    summary.map((row) => [String(row.date), num(row.total_net_inflow), num(row.total_net_assets), num(row.total_value_traded), num(row.cum_net_inflow), now]), updateAll(SUMMARY_COLUMNS, ["date"]));

  const DAY_COLUMNS = ["ticker", "date", "net_inflow", "net_assets", "value_traded", "volume", "prem_dsc", "cum_inflow", "fetched_at"];
  const failed: string[] = [];
  let days = 0;
  for (const fund of funds) {
    const ticker = String(fund.ticker);
    try {
      const rows = await soso(`/openapi/v1/etfs/${encodeURIComponent(ticker)}/history`);
      days += await db.insertMany("etf_fund_days", DAY_COLUMNS,
        rows.map((row) => [ticker, String(row.date), num(row.net_inflow), num(row.net_assets), num(row.value_traded), num(row.volume), num(row.prem_dsc), num(row.cum_inflow), now]), updateAll(DAY_COLUMNS, ["ticker", "date"]));
    } catch (error) {
      failed.push(`${ticker} (${(error as Error).message})`);
    }
  }
  note = `funds=${funds.length} summary_days=${summary.length} fund_days=${days}${failed.length ? ` failed: ${failed.join("; ")}` : ""}`;
} catch (error) {
  note = `stopped: ${(error as Error).message}`;
  process.exitCode = 1;
} finally {
  await finishRun(db, runId, calls, note);
  console.log(`etf: ${calls} calls (${await used()} of ${DAILY_LIMIT} today) ${note}`);
  await db.close();
}
