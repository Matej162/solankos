"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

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

/** How long one insight stays in the Daily briefing before the next (after Coinlee's news page, looked at only). */
const BRIEF_MS = 12_000;

/** The three newest CoinGecko insights, one at a time, with arrows and dots. Moves on by itself every BRIEF_MS, not while
 * the pointer is over it or focus is in it, and never with prefers-reduced-motion; a click on an arrow or dot starts the
 * wait again. */
function Briefing({ insights, now }: { insights: FeedItem[]; now: number }) {
  const [at, setAt] = useState(0);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [clicks, setClicks] = useState(0);
  const n = insights.length;
  useEffect(() => {
    if (n < 2 || hover || focus || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(() => setAt((a) => (a + 1) % n), BRIEF_MS);
    return () => window.clearTimeout(t);
  }, [at, n, hover, focus, clicks]);
  if (!n) return null;
  const i = insights[at % n];
  const go = (k: number) => { setAt(((k % n) + n) % n); setClicks((c) => c + 1); };
  return (
    <section className="news-pulse news-brief" aria-roledescription="carousel" aria-label="Daily briefing"
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false); }}>
      <div className="news-pulse-head">
        <span>Daily briefing</span>
        <span style={{ display: "flex", gap: 4 }}>
          <button type="button" className="news-arrow" aria-label="Previous insight" onClick={() => go(at - 1)}>‹</button>
          <button type="button" className="news-arrow" aria-label="Next insight" onClick={() => go(at + 1)}>›</button>
        </span>
      </div>
      <div key={i.key} className="news-brief-body news-brief-in" aria-live={hover || focus ? "polite" : "off"}>
        <span className="news-meta"><span className="news-tag" style={{ color: "var(--up)" }}>CoinGecko insights</span><span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>{ago(i.postedAt, now)}</span></span>
        <b className="clamp-2" style={{ font: "600 14.5px/1.35 var(--font-geist), sans-serif" }}>{i.title}</b>
        {i.summary && <p className="clamp-5" style={{ margin: 0, font: "400 13px/1.55 var(--font-geist), sans-serif", color: "var(--text2)" }}>{i.summary}</p>}
      </div>
      <div className="news-dots">
        {insights.map((x, k) => (<button key={x.key} type="button" aria-label={`Insight ${k + 1} of ${n}`} aria-current={k === at % n} data-on={k === at % n} onClick={() => go(k)} />))}
      </div>
    </section>
  );
}

/** Stories per page of "More" (after Coinlee's news page, looked at only). */
const PER_PAGE = 12;

/* the page of "More" lives in the URL (?page=2), so it can be shared and Back works; read through useSyncExternalStore
 * (1 on the server, the URL's value in the browser) */
const PAGE_EVENT = "pulse-news-page";
function subscribePage(cb: () => void) {
  window.addEventListener("popstate", cb); window.addEventListener(PAGE_EVENT, cb);
  return () => { window.removeEventListener("popstate", cb); window.removeEventListener(PAGE_EVENT, cb); };
}
const urlPage = () => Math.max(1, Math.floor(Number(new URLSearchParams(window.location.search).get("page"))) || 1);
function pageHref(p: number) {
  const u = new URL(window.location.href);
  if (p > 1) u.searchParams.set("page", String(p)); else u.searchParams.delete("page");
  return u.pathname + u.search + u.hash;
}
function setUrlPage(p: number, how: "push" | "replace") {
  if (p === urlPage()) return;
  window.history[how === "push" ? "pushState" : "replaceState"](window.history.state, "", pageHref(p));
  window.dispatchEvent(new Event(PAGE_EVENT));
}

/** Prev · 1 2 3 … Last · Next: three page numbers around the current one, "1 …" and "… Last" when they are out of view. */
function Pager({ page, pages, go }: { page: number; pages: number; go: (p: number) => void }) {
  const from = Math.max(1, Math.min(page - 1, pages - 2)), to = Math.min(pages, from + 2);
  const nums = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const link = (p: number, label: React.ReactNode, opts: { off?: boolean; on?: boolean; aria?: string } = {}) => opts.off
    ? <span className="news-page" aria-disabled="true">{label}</span>
    : <a className="news-page" href={`?page=${p}`} data-on={opts.on} aria-current={opts.on ? "page" : undefined} aria-label={opts.aria}
        onClick={(e) => { e.preventDefault(); go(p); }}>{label}</a>;
  return (
    <nav className="news-pager" aria-label="More news, pages">
      {link(page - 1, "‹ Prev", { off: page === 1, aria: "Previous page" })}
      {from > 1 && <>{link(1, "1", { aria: "Page 1" })}<span className="news-gap">…</span></>}
      {nums.map((p) => <span key={p}>{link(p, p, { on: p === page, aria: `Page ${p}` })}</span>)}
      {to < pages && <><span className="news-gap">…</span>{link(pages, "Last", { aria: `Last page, ${pages}` })}</>}
      {link(page + 1, "Next ›", { off: page === pages, aria: "Next page" })}
    </nav>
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
  const pages = Math.max(1, Math.ceil(more.length / PER_PAGE));
  const page = Math.min(useSyncExternalStore(subscribePage, urlPage, () => 1), pages);
  const shown = more.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const moreRef = useRef<HTMLDivElement>(null);
  const goPage = (p: number) => {
    setUrlPage(Math.min(Math.max(1, p), pages), "push");
    moreRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        {head}
        <div className="seg" role="tablist" aria-label="Show">
          {FILTERS.map(([v, l]) => (<button key={v} role="tab" aria-selected={f === v} data-on={f === v} onClick={() => { setF(v); setUrlPage(1, "replace"); }}>{l}</button>))}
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
        <div ref={moreRef} className="news-more" style={{ display: "flex", flexDirection: "column" }}>
          <span className="mono" style={{ paddingBottom: 10, fontSize: 11, letterSpacing: "0.1em", color: "var(--dim)" }}>MORE{pages > 1 ? ` · PAGE ${page} OF ${pages}` : ""}</span>
          {shown.map((n) => (
            <Open key={n.key} item={n} className="news-row">
              <div className="news-thumb"><Picture item={n} small /></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <span className="clamp-3" style={{ font: "500 14.5px/1.35 var(--font-geist), sans-serif" }}>{n.title}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ font: "600 11.5px/1 var(--font-geist), sans-serif", color: COLOR[n.kind] }}>{n.source}</span><span className="news-tag">{n.tag}</span></span>
              </div>
              <span className="mono" style={{ fontSize: 11, color: "var(--dim)", whiteSpace: "nowrap" }}>{ago(n.postedAt, now)}</span>
            </Open>
          ))}
          {pages > 1 && <Pager page={page} pages={pages} go={goPage} />}
        </div>
      )}
    </div>
  );
}
