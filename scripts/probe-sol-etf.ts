import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * SOL ETF probe on the SoSoValue open API: the US SOL ETF list, the daily summary history (flows, net assets) and the
 * per-fund history of each fund. The key comes from .env (SOSOVALUE_API_KEY) and is never printed or saved; responses go
 * to out/sosovalue/ (git-ignored) under the request path only. SoSoValue allows 20 calls a minute and 100,000 a month
 * (documented, 7 December 2026) and the key is shared with Coinlee, so calls are spaced 3.1 s apart and the probe stops
 * after MAX_CALLS.
 */

const ROOT = resolve(import.meta.dirname, "..");
if (existsSync(resolve(ROOT, ".env"))) process.loadEnvFile(resolve(ROOT, ".env"));
const KEY = (process.env.SOSOVALUE_API_KEY ?? "").trim();
if (!KEY) throw new Error("SOSOVALUE_API_KEY is empty: write it into .env (the value is never printed).");

const BASE = "https://openapi.sosovalue.com";
const OUT = resolve(ROOT, "out", "sosovalue");
mkdirSync(OUT, { recursive: true });
const MAX_CALLS = 20;
let calls = 0;

async function soso(path: string, name: string): Promise<unknown> {
  if (calls >= MAX_CALLS) throw new Error(`call cap ${MAX_CALLS} reached`);
  if (calls > 0) await new Promise((r) => setTimeout(r, 3_100));
  calls += 1;
  const started = Date.now();
  const response = await fetch(BASE + path, { headers: { accept: "application/json", "x-soso-api-key": KEY }, signal: AbortSignal.timeout(30_000) });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* kept as text */
  }
  const limits = [...response.headers].filter(([k]) => /ratelimit|retry-after/i.test(k)).map(([k, v]) => `${k}=${v}`).join(" ");
  writeFileSync(resolve(OUT, `${name}.json`), JSON.stringify({ path, status: response.status, body }, null, 2));
  console.log(`${response.status} ${Date.now() - started} ms ${path} ${limits}`);
  return body;
}

/** SoSoValue wraps payloads as { code, msg, data }; data may be an array or an object holding a list. */
function data(body: unknown): unknown {
  return body && typeof body === "object" && "data" in body ? (body as { data: unknown }).data : body;
}
function list(body: unknown): Record<string, unknown>[] {
  const d = data(body);
  if (Array.isArray(d)) return d as Record<string, unknown>[];
  if (d && typeof d === "object") for (const v of Object.values(d)) if (Array.isArray(v)) return v as Record<string, unknown>[];
  return [];
}

const etfs = list(await soso("/openapi/v1/etfs?symbol=SOL&country_code=US", "etfs-sol"));
console.log(`\nSOL ETFs: ${etfs.length}`);
for (const e of etfs) console.log(" ", JSON.stringify(e));

const summary = list(await soso("/openapi/v1/etfs/summary-history?symbol=SOL&country_code=US&limit=300", "summary-history-sol"));
console.log(`\nsummary-history rows: ${summary.length}`);
if (summary.length) {
  console.log("  keys:", Object.keys(summary[0]).join(", "));
  console.log("  first:", JSON.stringify(summary[0]));
  console.log("  last:", JSON.stringify(summary[summary.length - 1]));
}

for (const e of etfs) {
  const ticker = String(e.ticker ?? e.symbol ?? e.code ?? "");
  if (!ticker) continue;
  const rows = list(await soso(`/openapi/v1/etfs/${encodeURIComponent(ticker)}/history`, `history-${ticker}`));
  const dates = rows.map((r) => String(r.date ?? r.data_date ?? r.trade_date ?? "")).filter(Boolean).sort();
  console.log(`\n${ticker}: ${rows.length} rows, ${dates[0] ?? "?"} … ${dates[dates.length - 1] ?? "?"}`);
  if (rows.length) console.log("  keys:", Object.keys(rows[0]).join(", "));
}
console.log(`\ncalls: ${calls}`);
