import { ImageResponse } from "next/og";
import { OgCard } from "@/lib/server/og-card";
import { hrs, num, share, usd, weekFacts } from "@/lib/server/weekly";

/** The Weekly report's shared-link card (8 December 2026): the week's title and three numbers, strict definition. */
export const revalidate = 1800;

export async function GET() {
  const f = await weekFacts("strict");
  const numbers = !f ? [] : [
    f.never !== null ? { value: share(f.never), label: `of new tokens never got a real market (n=${num(f.c.sampled)})` } : null,
    f.c.medianLifeHours !== null ? { value: hrs(f.c.medianLifeHours), label: "median lifetime of a token that ever had a real market" } : null,
    f.etfPublished.length ? { value: usd(f.etfSum), label: `SOL ETF net flow, ${f.etfPublished.length} published days` } : f.covered.length ? { value: num(f.launchTotal), label: `memecoin launches indexed on ${f.covered.length} days` } : null,
  ].filter((x): x is { value: string; label: string } => !!x);
  return new ImageResponse(
    <OgCard kicker="Weekly report" title={f ? `Memecoin survival, ${f.title}` : "Memecoin survival, weekly"} numbers={numbers} foot="Data by CoinGecko API · SoSoValue" />,
    { width: 1200, height: 630 },
  );
}
