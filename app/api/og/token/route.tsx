import { ImageResponse } from "next/og";
import { OgToken } from "@/lib/server/og-card";
import { readCard } from "@/lib/server/og-sign";

/** The Token report's shared-link card (13 December 2026): drawn from the signed text in its URL (the page's
 * generateMetadata wrote it from the same report), so no CoinGecko call. Unsigned or altered: no image. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const card = readCard(q.get("d"), q.get("s"));
  if (!card) return new Response("Not a Token report card.", { status: 404 });
  return new ImageResponse(<OgToken {...card} />, { width: 1200, height: 630, headers: { "cache-control": "public, max-age=86400, immutable" } });
}
