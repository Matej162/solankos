/**
 * CoinGecko Pro on the server only (the key never reaches the browser). Every response is cached by Next for
 * `revalidate` seconds, so the number of calls does not grow with visitors.
 */
const BASE = "https://pro-api.coingecko.com/api/v3";

/* When CoinGecko last refused or failed (429, 5xx, network), per server instance: the Token report then says
 * "CoinGecko is busy" instead of "no data" (14 December 2026, final audit). */
let busyAt = 0;
export const cgBusy = () => Date.now() - busyAt < 60_000;

/* revalidate 0 (8 December 2026): no cache at all. Next serves a cached response stale-while-revalidate: the first
 * request after the period still gets the old copy and only refreshes it in the background. For a live Token report
 * that copy could be a day old (the last visit), while the age is counted from now, so an active token read "Dead". */
export async function cg<T>(path: string, params: Record<string, string | number | boolean> = {}, revalidate = 600): Promise<T | null> {
  const key = process.env.COINGECKO_PRO_API_KEY?.trim();
  if (!key) return null;
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  try {
    const response = await fetch(url, { headers: { accept: "application/json", "x-cg-pro-api-key": key }, ...(revalidate === 0 ? { cache: "no-store" as const } : { next: { revalidate } }) });
    if (!response.ok) {
      if (response.status === 429 || response.status >= 500) busyAt = Date.now();
      return null;
    }
    return (await response.json()) as T;
  } catch {
    busyAt = Date.now();
    return null;
  }
}

/* The Token report's own cache (Matej, 8 December 2026): a response is reused for at most `ttl` seconds (default 60) and
 * never after that. Unlike Next's cache there is no stale copy: once the time is up the request waits for a fresh read.
 * Requests for the same URL in flight at once share one call. An empty answer (error) is not kept. Per server instance. */
const fresh = new Map<string, { at: number; value: Promise<unknown> }>();
export async function cgFresh<T>(path: string, params: Record<string, string | number | boolean> = {}, ttl = 60): Promise<T | null> {
  const key = path + "?" + new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const now = Date.now();
  const hit = fresh.get(key);
  if (hit && now - hit.at < ttl * 1000) return hit.value as Promise<T | null>;
  if (fresh.size > 500) for (const [k, v] of fresh) if (now - v.at >= ttl * 1000) fresh.delete(k);
  const value = cg<T>(path, params, 0);
  fresh.set(key, { at: now, value });
  const result = await value;
  if (result === null && fresh.get(key)?.value === value) fresh.delete(key);
  return result;
}

export type MarketCoin = {
  id: string; symbol: string; name: string; image: string; current_price: number; market_cap: number | null; total_volume: number | null;
  price_change_percentage_1h_in_currency?: number | null; price_change_percentage_24h_in_currency?: number | null; price_change_percentage_7d_in_currency?: number | null;
  sparkline_in_7d?: { price: number[] };
  ath?: number | null; ath_change_percentage?: number | null; ath_date?: string | null;
  last_updated?: string;
};
export type Category = { id: string; name: string; market_cap: number | null; market_cap_change_24h: number | null; volume_24h: number | null; updated_at: string };

export const RANGES = { "24H": 1, "7D": 7, "1M": 30, "3M": 90, "1Y": 365, ALL: "max" } as const;
export type Range = keyof typeof RANGES;

/** SOL price and market cap history for a range: [ms, price][] and [ms, cap][] */
export async function solChart(range: Range) {
  const data = await cg<{ prices: number[][]; market_caps: number[][] }>("/coins/solana/market_chart", { vs_currency: "usd", days: RANGES[range] }, range === "24H" ? 300 : 3600);
  return data ? { prices: data.prices, caps: data.market_caps } : null;
}

/* Wrapped SOL: read in the same tokens/multi call as the stablecoins, only for SOL's logo (image_url; 5 December 2026) */
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const SOLANA_STABLE_MINTS = { USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" };
