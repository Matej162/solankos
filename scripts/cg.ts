import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * A small CoinGecko Pro client for the research scripts. The key comes from .env (COINGECKO_PRO_API_KEY) and is never
 * printed, logged or written to a file: responses are saved to out/ (git-ignored) with the request path only.
 */

const ROOT = resolve(import.meta.dirname, "..");
if (existsSync(resolve(ROOT, ".env"))) process.loadEnvFile(resolve(ROOT, ".env"));

export const BASE = "https://pro-api.coingecko.com/api/v3";

export function apiKey(): string {
  const key = (process.env.COINGECKO_PRO_API_KEY ?? "").trim();
  if (!key) throw new Error("COINGECKO_PRO_API_KEY is empty: write it into .env (the value is never printed).");
  return key;
}

export type CgResult = {
  path: string;
  status: number;
  ms: number;
  body: unknown;
  /** Rate and credit headers, when the API sends them (no key material). */
  headers: Record<string, string>;
  savedAs: string | null;
};

let calls = 0;
export const callCount = () => calls;

/**
 * Pacing and accounting for the long-running jobs (Solana Pulse): at most one call every `minIntervalMs` (default 250 ms,
 * 240 a minute, half the plan's 500), and an `onCall` hook that counts every call against the day's budget before it is
 * made. The key is shared with Coinlee, so the budget is a hard stop, not a warning.
 */
export const pacing: { minIntervalMs: number; onCall: ((path: string) => void | Promise<void>) | null } = { minIntervalMs: 0, onCall: null };
let lastCallAt = 0;
const sleep = (ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

const KEEP_HEADERS = /ratelimit|rate-limit|credit|x-cg|retry-after|cache|age/i;

/**
 * One GET; the response is saved to out/<name>.json when a name is given. With pacing on, a 429, a 5xx or a dropped
 * connection is tried again up to three times with a growing wait; every attempt counts as a call. timeoutMs: how long
 * one attempt may take (30 s unless given; 12 December 2026, market.ts gives tokens/multi 60 s).
 */
export async function cg(path: string, params: Record<string, string | number | boolean | undefined> = {}, name?: string, timeoutMs = 30_000): Promise<CgResult> {
  const url = new URL(BASE + path);
  for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, String(value));
  const retries = pacing.minIntervalMs > 0 ? 3 : 0;
  for (let attempt = 0; ; attempt += 1) {
    const wait = lastCallAt + pacing.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    await pacing.onCall?.(path);
    try {
      const result = await once(url, name, timeoutMs);
      if ((result.status === 429 || result.status >= 500) && attempt < retries) {
        await sleep(2_000 * 2 ** attempt);
        continue;
      }
      return result;
    } catch (error) {
      if (attempt >= retries) throw error;
      await sleep(2_000 * 2 ** attempt);
    }
  }
}

async function once(url: URL, name?: string, timeoutMs = 30_000): Promise<CgResult> {
  const started = Date.now();
  calls += 1;
  const response = await fetch(url, { headers: { accept: "application/json", "x-cg-pro-api-key": apiKey() }, signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON: kept as text */
  }
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    if (KEEP_HEADERS.test(key)) headers[key] = value;
  });
  let savedAs: string | null = null;
  if (name) {
    mkdirSync(resolve(ROOT, "out"), { recursive: true });
    savedAs = `out/${name}.json`;
    writeFileSync(resolve(ROOT, savedAs), JSON.stringify({ path: url.pathname + url.search, status: response.status, headers, body }, null, 2));
  }
  return { path: url.pathname + url.search, status: response.status, ms: Date.now() - started, body, headers, savedAs };
}

/** The shape of a JSON value, a few levels deep, for the report: keys and types, arrays by their first item. */
export function shape(value: unknown, depth = 3): unknown {
  if (Array.isArray(value)) return value.length ? [`${value.length} items`, shape(value[0], depth - 1)] : ["0 items"];
  if (value && typeof value === "object") {
    if (depth <= 0) return "{…}";
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, inner]) => [key, shape(inner, depth - 1)]));
  }
  return value === null ? "null" : typeof value;
}
