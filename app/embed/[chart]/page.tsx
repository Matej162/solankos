import { notFound } from "next/navigation";
import { AreaChart } from "@/components/AreaChart";
import { SolPriceChart } from "@/components/SolPriceChart";
import { memeSentence, overview, solSentence } from "@/lib/server/overview";

export const revalidate = 300;

/** A chart alone, for an iframe on another site. It renders fresh data on every revalidation, so it stays live. */
export default async function EmbedPage({ params }: { params: Promise<{ chart: string }> }) {
  const { chart } = await params;
  if (!["sol-price", "memecoins"].includes(chart)) notFound();
  const o = await overview("strict");
  const title = chart === "sol-price" ? "SOL Price" : "Solana Memecoins Market Cap";
  const note = chart === "sol-price" ? solSentence(o.solPoints) : memeSentence(o.memeSeries);
  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8, minHeight: "100vh", background: "var(--panel)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span className="section-title" style={{ fontSize: 14.5 }}>{title}{chart === "memecoins" && <span className="badge badge-warn" style={{ marginLeft: 8 }}>Reconstructed history</span>}</span>
        <a href="/" target="_blank" rel="noopener" className="kicker" style={{ textTransform: "none" }}>solana pulse ↗</a>
      </div>
      {note && <p className="section-note" style={{ margin: 0 }}>{note}</p>}
      {chart === "sol-price" ? <SolPriceChart initial={o.solPoints} /> : <AreaChart points={o.memeSeries} label={title} height={260} />}
      <span className="kpi-sub">Data by CoinGecko API</span>
    </div>
  );
}
