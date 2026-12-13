import { notFound } from "next/navigation";
import { AreaChart } from "@/components/AreaChart";
import { ReconLegend } from "@/components/ReconLegend";
import { SolPriceChart } from "@/components/SolPriceChart";
import { SurvivalChart } from "@/components/SurvivalChart";
import { memeSentence, overview, solSentence } from "@/lib/server/overview";
import { curvesSentence, survival } from "@/lib/server/survival";

export const revalidate = 300;

/** A chart alone, for an iframe on another site. It renders fresh data on every revalidation, so it stays live. */
export default async function EmbedPage({ params }: { params: Promise<{ chart: string }> }) {
  const { chart } = await params;
  if (!["sol-price", "memecoins", "survival"].includes(chart)) notFound();
  if (chart === "survival") {
    const d = await survival("default");
    if (!d) notFound();
    return (
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8, minHeight: "100vh", background: "var(--panel)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span className="section-title" style={{ fontSize: 14.5 }}>Survival of new Solana tokens by launchpad <span className="kicker">loose · sample n={d.pools}</span></span><a href="/survival" target="_blank" rel="noopener" className="kicker" style={{ textTransform: "none" }}>solana pulse ↗</a></div>
        {curvesSentence(d) && <p className="section-note" style={{ margin: 0 }}>{curvesSentence(d)}</p>}
        <SurvivalChart curves={d.curves} height={260} />
        <span className="kpi-sub">Data by CoinGecko API · Kaplan–Meier on a daily random sample</span>
      </div>
    );
  }
  const o = await overview("default");
  const title = chart === "sol-price" ? "SOL Price" : "Solana Memecoins Market Cap";
  const note = chart === "sol-price" ? solSentence(o.solPoints) : memeSentence(o.memeSeries);
  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8, minHeight: "100vh", background: "var(--panel)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span className="section-title" style={{ fontSize: 14.5 }}>{title}</span>
        <a href="/" target="_blank" rel="noopener" className="kicker" style={{ textTransform: "none" }}>solana pulse ↗</a>
      </div>
      {note && <p className="section-note" style={{ margin: 0 }}>{note}</p>}
      {chart === "sol-price" ? <SolPriceChart initial={o.solPoints} /> : <AreaChart points={o.memeSeries} label={title} tipLabel="Market cap" height={260} />}
      {chart === "memecoins" && <ReconLegend measuredFrom={o.measuredFrom} top={o.recon?.top ?? 50} />}
      <span className="kpi-sub">Data by CoinGecko API</span>
    </div>
  );
}
