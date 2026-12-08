import type { Metadata } from "next";
import { NewsFeed, type FeedItem } from "@/components/NewsFeed";
import { solanaNews } from "@/lib/server/market";
import { pulseToday } from "@/lib/server/overview";

export const metadata: Metadata = { title: "News" };
export const revalidate = 600;

const TOPIC: Record<string, string> = { solana: "Solana", bonk: "BONK", dogwifcoin: "WIF", "pudgy-penguins": "PENGU", "official-trump": "TRUMP", fartcoin: "FARTCOIN" };
const usd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${v.toFixed(2)}`);
/** When this page version was built (ISR, at most revalidate seconds old): "2h ago" counts from here. */
const builtAt = () => Date.now();
const signed = (v: number, digits = 1) => <span className={v >= 0 ? "up" : "down"}>{v >= 0 ? "+" : "−"}{Math.abs(v).toFixed(digits)}%</span>;

/** News (8 December 2026, after Design's "SP News"): CoinGecko's Solana news and insights, newest first, filtered by
 * keepNews as before; beside the lead story three of today's market numbers, not about the article. */
export default async function NewsPage() {
  const [{ news, insights }, today] = await Promise.all([solanaNews(), pulseToday()]);
  const now = builtAt();
  const items: FeedItem[] = [
    ...news.map((n) => ({ key: n.url, kind: "news" as const, title: n.title, summary: null, url: n.url, image: n.image ?? null, source: n.source_name ?? n.author ?? "News", tag: TOPIC[n.topic] ?? n.topic, postedAt: n.posted_at })),
    ...insights.map((i, k) => ({ key: `insight-${k}-${i.posted_at}`, kind: "insight" as const, title: i.title, summary: i.description ?? null, url: null, image: null, source: "CoinGecko insights", tag: "Insight", postedAt: i.posted_at })),
  ].sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));
  const rows: Array<[string, React.ReactNode]> = [
    ["SOL price", today.sol ? <>{`$${today.sol.usd.toFixed(2)}`} {signed(today.sol.change24)}</> : "–"],
    ["Solana memecoins market cap", today.meme ? <>{usd(today.meme.cap)} {today.meme.change24 !== null && signed(today.meme.change24)}</> : "–"],
    [`SOL ETF net flow${today.etf ? `, ${new Date(today.etf.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}` : ""}`, today.etf ? (today.etf.flow === 0 ? "$0" : <span className={today.etf.flow > 0 ? "up" : "down"}>{today.etf.flow > 0 ? "+" : "−"}{usd(Math.abs(today.etf.flow))}</span>) : "–"],
  ];
  return (
    <div className="content">
      <NewsFeed
        items={items}
        now={now}
        head={
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="kicker">News · {new Date(now).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</span>
            <h1 className="page-title" style={{ fontSize: 30, letterSpacing: "-0.025em" }}>What moved Solana today</h1>
          </div>
        }
        aside={
          <div className="news-pulse">
            <div className="news-pulse-head"><span>Pulse today</span><a href="/market">Market →</a></div>
            {rows.map(([k, v]) => (<div key={k} className="news-pulse-row"><span>{k}</span><b>{v}</b></div>))}
          </div>
        }
      />
      <footer className="src">News and insights from the CoinGecko API (images are CoinGecko&apos;s copies) · links open the original article · Pulse today: CoinGecko API, SoSoValue.</footer>
    </div>
  );
}
