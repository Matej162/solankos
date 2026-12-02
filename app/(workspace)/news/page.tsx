import type { Metadata } from "next";
import { solanaNews } from "@/lib/server/market";

export const metadata: Metadata = { title: "News" };
export const revalidate = 600;

const TOPIC: Record<string, string> = { solana: "Solana", bonk: "BONK", dogwifcoin: "WIF", "pudgy-penguins": "PENGU", "official-trump": "TRUMP", fartcoin: "FARTCOIN" };

export default async function NewsPage() {
  const { news, insights } = await solanaNews();
  const now = Date.parse(news[0]?.posted_at ?? "") || 0;
  const ago = (iso: string) => {
    const h = (now - Date.parse(iso)) / 3_600_000;
    return h < 1 ? "latest hour" : h < 24 ? `${Math.round(h)} h before the newest` : `${Math.round(h / 24)} d before the newest`;
  };
  const memeCount = news.filter((n) => n.topic !== "solana").length;
  return (
    <div className="content">
      <header className="page-head"><div><h1 className="page-title">News</h1><p className="page-sub">Solana news and CoinGecko insights, newest first.</p></div></header>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(280px, 1fr)", gap: 22 }}>
        <section className="panel" style={{ display: "flex", flexDirection: "column" }}>
          <div className="section-head panel-pad" style={{ paddingBottom: 6 }}><h2 className="section-title">Latest</h2><span className="kicker">{news.length} articles · Solana and the largest Solana memecoins</span></div>
          {news.map((n) => (
            <a key={n.url} href={n.url} target="_blank" rel="noopener" style={{ display: "flex", flexDirection: "column", gap: 4, padding: "12px 20px", borderTop: "1px solid var(--line)" }}>
              <span style={{ fontWeight: 600, lineHeight: 1.35 }}>{n.title}</span>
              <span className="kpi-sub">{n.source_name ?? n.author ?? "–"} · {new Date(n.posted_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC · {ago(n.posted_at)} · <span className="badge badge-acc">{TOPIC[n.topic] ?? n.topic}</span></span>
            </a>
          ))}
          {!news.length && <p className="section-note panel-pad">No news from CoinGecko right now.</p>}
          <p className="kpi-sub panel-pad" style={{ margin: 0 }}>{memeCount} of these are about memecoins: CoinGecko has news only for coins with a CoinGecko id, so new launches never have any. Data by CoinGecko API.</p>
        </section>
        <section className="panel" style={{ display: "flex", flexDirection: "column", alignSelf: "start" }}>
          <div className="section-head panel-pad" style={{ paddingBottom: 6 }}><h2 className="section-title">CoinGecko insights</h2><span className="kicker">Solana · {insights.length}</span></div>
          {insights.map((i, k) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "12px 20px", borderTop: "1px solid var(--line)" }}>
              <b style={{ fontSize: 13.5, lineHeight: 1.35 }}>{i.title}</b>
              {i.description && <span className="section-note" style={{ fontSize: 12.5 }}>{i.description}</span>}
              <span className="kpi-sub">{new Date(i.posted_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
