import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { cgFresh } from "@/lib/server/coingecko";
import { allowReport } from "@/lib/server/token";

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Token report, "ALL" on the price chart (Matej, 9 December 2026): daily candles of one pool, one CoinGecko call, only
 * when a visitor picks ALL. The same 60 s cache as the report (never a stale copy) and the same per-IP limit.
 */
export async function GET(request: Request) {
  const pool = new URL(request.url).searchParams.get("pool") ?? "";
  if (!B58.test(pool)) return NextResponse.json({ error: "pool must be a Solana pool address" }, { status: 400 });
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowReport(ip)) return NextResponse.json({ error: "Too many requests from this address in 10 minutes." }, { status: 429 });
  const r = await cgFresh<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(`/onchain/networks/solana/pools/${pool}/ohlcv/day`, { aggregate: 1, limit: 1000, currency: "usd" });
  const list = r?.data?.attributes?.ohlcv_list;
  if (!list) return NextResponse.json({ error: "CoinGecko returned no daily candles for this pool." }, { status: 502 });
  const points = list.map((c) => ({ t: c[0], close: c[4], volume: c[5] })).sort((a, b) => a.t - b.t);
  return NextResponse.json({ pool, points, source: "CoinGecko API" }, { headers: { "cache-control": "no-store" } });
}
