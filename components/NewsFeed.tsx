"use client";
import { useState } from "react";

/**
 * The News page's feed (8 December 2026, after Design's "SP News"; layout after Coinlee's news page, looked at only):
 * a lead story as a full-width picture with its text on a dark fade, beside it "Pulse today" and a "Daily briefing"
 * carousel of the three newest CoinGecko insights; under it three cards and a "More" list, with a switch All / Solana
 * news / CoinGecko insights. Images are only CoinGecko's own copy of the article image (the /news "image" field); with
 * none, or one that fails to load, a tile on the type's colour of exactly the same size. Every box has a fixed size or
 * ratio and every title at most three lines, so the layout does not move with the content.
 * CoinGecko insights carry no link, image or source in the API, so they are not clickable.
 */
export type FeedItem = { key: string; kind: "news" | "insight"; title: string; summary: string | null; url: string | null; image: string | null; source: string; tag: string; postedAt: string };

const COLOR = { news: "var(--acc)", insight: "var(--up)" } as const;
const FILTERS = [["all", "All"], ["news", "Solana news"], ["insight", "CoinGecko insights"]] as const;

/** "2h ago" against the time the page was built (`now`, so server and browser agree). */
export function ago(iso: string, now: number) {
  const m = Math.max(0, (now - Date.parse(iso)) / 60_000);
  return m < 60 ? `${Math.max(1, Math.round(m))}m ago` : m < 48 * 60 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
}

/** Fills its box (whatever the picture's own shape: cover, centred); with no picture a tile of the same size. */
function Picture({ item, label = true, small = false }: { item: FeedItem; label?: boolean; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!item.image || failed) {
    const c = COLOR[item.kind];
    return (
      <div aria-hidden className="news-pic news-tile" style={{ background: `linear-gradient(135deg, color-mix(in oklch, ${c} 30%, var(--panel)), color-mix(in oklch, ${c} 8%, var(--panel)))`, font: small ? "600 10.5px/1.15 var(--font-geist), sans-serif" : "600 17px/1.2 var(--font-geist), sans-serif", padding: small ? 6 : 12 }}>
        {label ? item.source : null}
      </div>
    );
  }
  return <img className="news-pic" src={item.image} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

/** A link for news (new tab), a plain block for insights (no link in the API). */
function Open({ item, children, className }: { item: FeedItem; children: React.ReactNode; className?: string }) {
  return item.url
    ? <a href={item.url} target="_blank" rel="noopener" className={`news-link ${className ?? ""}`}>{children}</a>
    : <div className={className}>{children}</div>;
}

function Meta({ item, now, tag = true }: { item: FeedItem; now: number; tag?: boolean }) {
  return (
    <span className="news-meta">
      <span style={{ font: "600 12px/1 var(--font-geist), sans-serif", color: COLOR[item.kind] }}>{item.source}</span>
      {tag && <span className="news-tag">{item.tag}</span>}
      <span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>{ago(item.postedAt, now)}</span>
    </span>
  );
}

/** The three newest CoinGecko insights, one at a time, with arrows and dots. */
function Briefing({ insights, now }: { insights: FeedItem[]; now: number }) {
  const [at, setAt] = useState(0);
  if (!insights.length) return null;
  const n = insights.length, i = insights[at % n];
  return (
    <section className="news-pulse news-brief" aria-roledescription="carousel" aria-label="Daily briefing">
      <div className="news-pulse-head">
        <span>Daily briefing</span>
        <span style={{ display: "flex", gap: 4 }}>
          <button type="button" className="news-arrow" aria-label="Previous insight" onClick={() => setAt((at + n - 1) % n)}>‹</button>
          <button type="button" className="news-arrow" aria-label="Next insight" onClick={() => setAt((at + 1) % n)}>›</button>
        </span>
      </div>
      <div className="news-brief-body" aria-live="polite">
        <span className="news-meta"><span className="news-tag" style={{ color: "var(--up)" }}>CoinGecko insights</span><span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>{ago(i.postedAt, now)}</span></span>
        <b className="clamp-2" style={{ font: "600 14.5px/1.35 var(--font-geist), sans-serif" }}>{i.title}</b>
        {i.summary && <p className="clamp-5" style={{ margin: 0, font: "400 13px/1.55 var(--font-geist), sans-serif", color: "var(--text2)" }}>{i.summary}</p>}
      </div>
      <div className="news-dots">
        {insights.map((x, k) => (<button key={x.key} type="button" aria-label={`Insight ${k + 1} of ${n}`} aria-current={k === at % n} data-on={k === at % n} onClick={() => setAt(k)} />))}
      </div>
    </section>
  );
}

export function NewsFeed({ items, now, head, aside }: { items: FeedItem[]; now: number; head: React.ReactNode; aside: React.ReactNode }) {
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("all");
  const briefing = items.filter((i) => i.kind === "insight").slice(0, 3);
  /* under "All" the three insights of the Daily briefing are not shown a second time */
  const list = items.filter((i) => (f === "all" ? !briefing.includes(i) : i.kind === f));
  /* the lead is the newest story with a picture (CoinGecko insights have none); the rest stay newest first */
  const leadAt = Math.max(0, list.findIndex((i) => !!i.image));
  const lead = list[leadAt];
  const rest = list.filter((_, i) => i !== leadAt);
  const cards = rest.slice(0, 3), more = rest.slice(3);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        {head}
        <div className="seg" role="tablist" aria-label="Show">
          {FILTERS.map(([v, l]) => (<button key={v} role="tab" aria-selected={f === v} data-on={f === v} onClick={() => setF(v)}>{l}</button>))}
        </div>
      </div>
      <div className="news-top">
        {lead
          ? (
            <Open item={lead} className="news-hero">
              <Picture item={lead} label={false} />
              <div className="news-hero-text">
                <Meta item={lead} now={now} />
                <h2 className="news-lead-title clamp-3">{lead.title}</h2>
                {lead.summary && <p className="clamp-2" style={{ margin: 0, font: "400 15px/1.55 var(--font-geist), sans-serif", color: "rgba(255,255,255,0.78)" }}>{lead.summary}</p>}
              </div>
            </Open>
          )
          : <div className="news-hero news-hero-empty"><p className="section-note">Nothing from CoinGecko for this filter right now.</p></div>}
        <div className="news-side">
          {aside}
          <Briefing insights={briefing} now={now} />
        </div>
      </div>
      {cards.length > 0 && (
        <div className="news-cards">
          {cards.map((n) => (
            <Open key={n.key} item={n} className="news-card">
              <div className="news-frame"><Picture item={n} /></div>
              <Meta item={n} now={now} tag={false} />
              <h3 className="clamp-3 news-card-title">{n.title}</h3>
              {n.kind === "insight" && n.summary && <span className="section-note clamp-3" style={{ margin: 0, fontSize: 13 }}>{n.summary}</span>}
            </Open>
          ))}
        </div>
      )}
      {more.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span className="mono" style={{ paddingBottom: 10, fontSize: 11, letterSpacing: "0.1em", color: "var(--dim)" }}>MORE</span>
          {more.map((n) => (
            <Open key={n.key} item={n} className="news-row">
              <div className="news-thumb"><Picture item={n} small /></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <span className="clamp-3" style={{ font: "500 14.5px/1.35 var(--font-geist), sans-serif" }}>{n.title}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ font: "600 11.5px/1 var(--font-geist), sans-serif", color: COLOR[n.kind] }}>{n.source}</span><span className="news-tag">{n.tag}</span></span>
              </div>
              <span className="mono" style={{ fontSize: 11, color: "var(--dim)", whiteSpace: "nowrap" }}>{ago(n.postedAt, now)}</span>
            </Open>
          ))}
        </div>
      )}
    </div>
  );
}
