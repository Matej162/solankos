import { ImageResponse } from "next/og";
import { insightFor } from "@/lib/core/insight";
import { OgCard } from "@/lib/server/og-card";
import { overview } from "@/lib/server/overview";

/** The landing page's shared-link card (8 December 2026): today's Insight of the day (the one Market shows, the same
 * for every visitor), Loose definition, the default for a visitor without a choice (13 December 2026). */
export const revalidate = 600;

export async function GET() {
  const o = await overview("default");
  const insight = insightFor(o.pulse?.insights ?? [], o.insightPicks);
  const day = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return new ImageResponse(
    <OgCard
      kicker={`Insight of the day · ${day}`}
      hero={insight?.highlight}
      title={insight ? insight.text : "How long new Solana tokens survive, by launchpad"}
      numbers={[]}
      foot={insight?.n ? `${insight.n} · Data by CoinGecko API` : "Data by CoinGecko API"}
    />,
    { width: 1200, height: 630 },
  );
}
