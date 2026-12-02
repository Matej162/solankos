import { NextResponse } from "next/server";
import { RANGES, solChart, type Range } from "@/lib/server/coingecko";

/** SOL price for a chart range (CoinGecko, cached on the server). */
export async function GET(request: Request) {
  const range = new URL(request.url).searchParams.get("range") as Range;
  if (!(range in RANGES)) return NextResponse.json({ error: "range must be one of " + Object.keys(RANGES).join(", ") }, { status: 400 });
  const data = await solChart(range);
  return NextResponse.json({ range, points: (data?.prices ?? []).map(([t, v]) => ({ t, v })), source: "CoinGecko API" }, { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
