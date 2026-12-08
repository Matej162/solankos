"use client";
import { useState } from "react";

/**
 * The News page's feed (8 December 2026, after Design's "SP News"): a lead story, three cards and a "More" list, with a
 * switch All / Solana news / CoinGecko insights. Images are only CoinGecko's own copy of the article image (the /news
 * "image" field); with none, or one that fails to load, a tile with the source's name on the type's colour, the same size.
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

function Picture({ item, radius, fit = "cover", small = false }: { item: FeedItem; radius: number; fit?: "cover"; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  const box: React.CSSProperties = { position: "relative", width: "100%", height: "100%", borderRadius: radius, overflow: "hidden" };
  if (!item.image || failed) {
    const c = COLOR[item.kind];
    return (
      <div aria-hidden style={{ ...box, display: "grid", placeItems: "center", textAlign: "center", background: `linear-gradient(135deg, color-mix(in oklch, ${c} 30%, var(--panel)), color-mix(in oklch, ${c} 8%, var(--panel)))`, color: "var(--text)", font: small ? "600 10.5px/1.15 var(--font-geist), sans-serif" : "600 clamp(13px, 1.4vw, 18px)/1.2 var(--font-geist), sans-serif", padding: small ? 6 : 10 }}>
        {item.source}
      </div>
    );
  }
  return <div style={box}><img src={item.image} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: fit, display: "block", background: "var(--panel)" }} /></div>;
}

/** A link for news (new tab), a plain block for insights (no link in the API). */
function Open({ item, children, style }: { item: FeedItem; children: React.ReactNode; style?: React.CSSProperties }) {
  return item.url
    ? <a href={item.url} target="_blank" rel="noopener" className="news-link" style={style}>{children}</a>
    : <div style={style}>{children}</div>;
}

function Meta({ item, now, tag = true }: { item: FeedItem; now: number; tag?: boolean }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span style={{ font: "600 12px/1 var(--font-geist), sans-serif", color: COLOR[item.kind] }}>{item.source}</span>
      {tag && <span className="news-tag">{item.tag}</span>}
      <span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>{ago(item.postedAt, now)}</span>
    </span>
  );
}

export function NewsFeed({ items, now, head, aside }: { items: FeedItem[]; now: number; head: React.ReactNode; aside: React.ReactNode }) {
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("all");
  const list = items.filter((i) => f === "all" || i.kind === f);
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
      {!lead && <p className="section-note">Nothing from CoinGecko for this filter right now.</p>}
      {lead && (
        <article className="news-lead">
          <Open item={lead} style={{ display: "block", aspectRatio: "16 / 10" }}><Picture item={lead} radius={12} /></Open>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Meta item={lead} now={now} />
            <Open item={lead}><h2 className="news-lead-title">{lead.title}</h2></Open>
            {lead.summary && <p style={{ margin: 0, font: "400 15px/1.6 var(--font-geist), sans-serif", color: "var(--text2)" }}>{lead.summary}</p>}
            {aside}
            {lead.url && <a className="btn" href={lead.url} target="_blank" rel="noopener" style={{ alignSelf: "flex-start" }}>Read at {lead.source} ↗</a>}
          </div>
        </article>
      )}
      {cards.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 20 }}>
          {cards.map((n) => (
            <Open key={n.key} item={n} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ aspectRatio: "16 / 10" }}><Picture item={n} radius={10} /></div>
              <Meta item={n} now={now} tag={false} />
              <h3 style={{ margin: 0, font: "600 17px/1.3 var(--font-geist), sans-serif", letterSpacing: "-0.01em" }}>{n.title}</h3>
              {n.kind === "insight" && n.summary && <span className="section-note" style={{ margin: 0, fontSize: 13 }}>{n.summary}</span>}
            </Open>
          ))}
        </div>
      )}
      {more.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span className="mono" style={{ paddingBottom: 10, fontSize: 11, letterSpacing: "0.1em", color: "var(--dim)" }}>MORE</span>
          {more.map((n) => (
            <Open key={n.key} item={n} style={{ display: "grid", gridTemplateColumns: "96px minmax(0, 1fr) auto", gap: 16, alignItems: "center", padding: "12px 0", borderTop: "1px solid var(--line)" }}>
              <div style={{ width: 96, height: 60 }}><Picture item={n} radius={7} small /></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <span style={{ font: "500 14.5px/1.35 var(--font-geist), sans-serif" }}>{n.title}</span>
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
