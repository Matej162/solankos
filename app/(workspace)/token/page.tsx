import { LaunchpadLabel, LaunchpadMark } from "@/components/LaunchpadMark";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { CheckToken } from "@/components/CheckToken";
import { CopyButton } from "@/components/CopyButton";
import { FateCard, HOLDERS_SMALL_START, type FateContext } from "@/components/FateCard";
import { TokenLogo } from "@/components/TokenLogo";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { MIN_ALIVE } from "@/lib/core/best";
import { GT_SCORE_TEXT } from "@/lib/core/odds";
import { defFrom, siteUrl } from "@/lib/server/overview";
import { signCard, type TokenCard } from "@/lib/server/og-sign";
import { cache } from "react";
import { mintFromCoin, openableTokens, reportFor, type TokenReport } from "@/lib/server/token";
type Report = Exclude<TokenReport, { error: string }>;
import { dexName, LAUNCHPAD_DEXES } from "@/lib/core/pools";
import { DEFINITIONS, defLabel, HOURLY_RATE_SHARE } from "@/lib/core/survival-rules";
import { FLOW_WINDOWS, HALF_LIFE_MIN_POINTS, LIFE_MIN_POINTS, priceText } from "@/lib/core/token-metrics";
import { HoldersLine, PriceVolume } from "@/components/TokenCharts";

/* One live read per request (13 December 2026): generateMetadata (the shared-link card) and the page share it, and
 * the per-IP limit counts it once; a report from the 60 s report cache is not counted (lib/server/token.ts reportFor).
 * The fate card's Odds and curves are read inside the report. */
const load = cache((address: string, def: "strict" | "default", ip: string) => reportFor(address, def, ip));
const LIMITED = { ip: "You've checked a lot of tokens — give it a minute.", budget: "Live reports are paused for the rest of the day (UTC) to stay within our CoinGecko budget." } as const;
const clientIp = async () => (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

/* The shared-link card (13 December 2026, Matej): name, launchpad, age, status and the report's main sentence, drawn
 * by app/api/og/token from the signed text in its URL, so the image costs no CoinGecko call. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ address?: string; coin?: string }> }): Promise<Metadata> {
  const plain: Metadata = { title: "Token report" };
  const sp = await searchParams;
  const address = sp.address?.trim() || (sp.coin ? await mintFromCoin(sp.coin) : null);
  if (!address) return plain;
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const got = await load(address, def, await clientIp());
  if ("limited" in got || "error" in got.r) return plain;
  const card = cardOf(got.r, derive(got.r));
  const image = `/api/og/token?${signCard(card)}`;
  return {
    title: `$${card.sym} · Token report`,
    description: card.sentence,
    openGraph: { title: `$${card.sym}: ${card.status} · Solankos token report`, description: card.sentence, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", images: [image] },
  };
}
export const dynamic = "force-dynamic";

/* "alive · 6 h", "died at 40 min" (Try one) */
const shortAge = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`);
const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(3)}`);


/* The start page (Matej, 8 December 2026): no calls, everything from the cache (scripts/pulse/cache.ts tokenStart) */
type StartCard = { address: string | null; image: string | null; symbol: string; launchpad: string; createdAt: string; readAt: string; status: "alive" | "dead" | "never"; lifetimeHours: number | null; graduated: boolean };
type Start = { computedAt: string; cards: StartCard[]; fresh: StartCard | null; graduated: StartCard | null; alive?: StartCard[]; dead?: StartCard[] };
/* the capture the start page shows (9 December 2026): launch dates of its cards and the latest read, in the "i" */
const utcDay = (iso: string) => new Date(iso).toUTCString().slice(5, 16);
const captureSpan = (cards: StartCard[]) => {
  const t = cards.map((c) => c.createdAt).sort();
  const a = utcDay(t[0]), b = utcDay(t[t.length - 1]);
  return a === b ? a : `${a} – ${b}`;
};
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
/* the time of this request (the page is dynamic): ages count from launch to now */
const renderedAt = () => Date.now();

async function Search({ message, def }: { message?: string; def: "strict" | "default" }) {
  const start = await cached<Start>(`token-start:${def}`);
  const now = renderedAt();
  const age = (iso: string) => hrs((now - Date.parse(iso)) / 3_600_000);
  const defName = def === "strict" ? "Strict" : "Loose";
  /* only tokens that open (14 December 2026, Matej): CoinGecko must list a pool for them (one tokens/multi call, kept
   * 30 min); a dead pump.fun token can drop out of it. If the check fails, the list stays as it is. */
  const aliveList = (start?.alive ?? (start?.cards ?? []).filter((c) => c.status === "alive" && !c.graduated)).slice(0, 10);
  /* a cache written before these lists (14 December 2026): the dead come from the latest sample's fastest deaths
   * (Overview highlights, the same definition) */
  const deaths = start?.dead ? null : (await cached<{ fastestList?: Array<{ address: string | null; symbol: string; launchpad: string; createdAt: string; hours: number; image: string | null; graduated: boolean }> }>(`highlights:${def}`))?.fastestList ?? [];
  const deadList = (start?.dead ?? [...(start?.cards ?? []).filter((c) => c.status === "dead" && !c.graduated),
    ...(deaths ?? []).filter((d) => !d.graduated).map((d): StartCard => ({ address: d.address, image: d.image, symbol: d.symbol, launchpad: d.launchpad, createdAt: d.createdAt, readAt: d.createdAt, status: "dead", lifetimeHours: d.hours, graduated: false }))]).slice(0, 6);
  const all = [...aliveList, ...deadList, ...(start?.cards ?? [])].filter((c): c is StartCard => !!c?.address);
  const ok = all.length ? await openableTokens(all.map((c) => c.address!)) : null;
  const opens = (c: StartCard | null | undefined): c is StartCard => !!c?.address && (!ok || ok.has(c.address));
  /* not a copy named like BONK, the established example */
  const own = (c: StartCard) => c.symbol.replace(/^\$+/, "").toUpperCase() !== "BONK";
  const cards = (start?.cards ?? []).filter(opens);
  /* "Try one" by state (14 December 2026, Matej), from the latest sample under the chosen definition: the newest token
   * alive at our last read that still trades at the definition's hourly pace now (state A on its report), the newest
   * dead one (B), and BONK (established, E) */
  const pace = DEFINITIONS[def].minVolumeUsd * HOURLY_RATE_SHARE;
  const trading = (c: StartCard) => { const x = ok?.get(c.address!); return !ok || (!!x && x.hourTrades > 0 && x.hourVolume >= pace); };
  /* at least 2 h old (14 December 2026, Matej): an example that shows state A for sure */
  const alive = aliveList.find((c) => opens(c) && own(c) && trading(c) && now - Date.parse(c.createdAt) >= 2 * 3_600_000) ?? null;
  const dead = deadList.find((c) => opens(c) && own(c) && c.lifetimeHours !== null) ?? null;
  const tries = [
    alive ? { href: `/token?address=${alive.address}`, symbol: alive.symbol, image: alive.image, note: `alive · ${shortAge((now - Date.parse(alive.createdAt)) / 3_600_000)}` } : null,
    dead ? { href: `/token?address=${dead.address}`, symbol: dead.symbol, image: dead.image, note: `died at ${shortAge(dead.lifetimeHours!)}` } : null,
    { href: `/token?address=${BONK}`, symbol: "BONK", image: "/logos/bonk.jpg", note: "established" },
  ].filter((x) => x !== null);
  return (
    <div className="content dz">
      <section className="panel panel-pad tk-start">
        <span className="kicker">Token report</span>
        <h1 className="tk-hero">How long will this one live? Check it.</h1>
        <CheckToken hero button="Open report" />
        {message && <p className="err" role="alert" style={{ margin: 0 }}>{message}</p>}
        <div className="tk-try">
          <span className="kicker" style={{ display: "inline-flex", alignItems: "center" }}>Try one<Info text={`Picked from our latest sample by the ${defName} definition: the newest token at least 2 h old, alive at our last read and still trading at the definition's hourly pace now, and the newest that died (its lifetime as we measured it). BONK is an established token. Each has a pool on CoinGecko, so its report opens.`} /></span>
          {tries.map((t) => (
            <Link prefetch={false} key={t.href} href={t.href} className="btn tk-try-btn"><TokenLogo src={t.image} symbol={t.symbol} size={18} /><b>{t.symbol.replace(/^\$+/, "")}</b><span>{`· ${t.note}`}</span></Link>
          ))}
        </div>
      </section>
      {start && cards.length > 0 && (
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="section-head"><h2 className="section-title">From our latest sample</h2><Info text={`The newest tokens of our latest random sample (every capture window of the last ~24 h before it, PumpSwap left out): launched ${captureSpan(cards)} (UTC), last read ${utcDay(cards.reduce((m, c) => (c.readAt > m ? c.readAt : m), cards[0].readAt))}. Only tokens CoinGecko still lists a pool for, so each one opens. Age from launch to now; open one for its live status.`} /></div>
          <div className="tk-cards">
            {cards.map((c) => (
              <Link prefetch={false} key={c.address} href={`/token?address=${c.address}`} className="tk-card">
                <TokenLogo src={c.image} symbol={c.symbol} size={30} />
                <span className="tk-card-mid"><b className="tk-sym">{`$${c.symbol.replace(/^\$+/, "")}`}</b><span className="tk-lp"><LaunchpadLabel id={c.launchpad} size={12} />{`${c.graduated ? " · graduated" : ""} · ${age(c.createdAt)}`}</span></span>
              </Link>
            ))}
          </div>
          <span className="src">{`sample updated ${new Date(start.computedAt).toUTCString().slice(5, 22)} UTC`}</span>
        </section>
      )}
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span className="kicker">What you get</span>
        <div className="tk-get">
          <div><b>What usually happens</b><span>The fate card: what happened to tokens like it on its launchpad, with the survival curve from its age on.</span></div>
          <div><b>How tokens like this did</b><span>Its launch traits, such as GT Score, socials and early trading, against the same groups on Odds.</span></div>
          <div><b>Right now</b><span>Live signals: volume trend, holders, buys vs sells and top traders, read from CoinGecko as you open it.</span></div>
          <div><b>Its whole life</b><span>Price and volume from launch to now, or to its death, with graduation marked.</span></div>
        </div>
      </section>
    </div>
  );
}


/* What the page and its shared-link card (generateMetadata, app/api/og/token) both say about one report: the fate card's
 * lead (lib/core/fate.ts), with the token's symbol put in (Token report v3, 13 December 2026). */
function derive(r: Report) {
  const sym = r.symbol.replace(/^\$+/, "");
  const s = r.status;
  const statusWord: "Alive" | "Dead" | "Never alive" = s.alive ? "Alive" : s.everAlive ? "Dead" : "Never alive";
  const f = r.fate;
  const share = f.headline.share.replace(/\$SYM/g, `${sym}`);
  /* a graduate's new pool: the graduate state (D), or an alive graduate (A, survivor) */
  const newPoolDex = f.state === "GRADUATED" ? f.liquidity.newPoolDex : "view" in f && f.graduate ? f.graduate.liquidity.newPoolDex : null;
  const graduated = f.state === "GRADUATED" || ("view" in f && !!f.graduate);
  /* age from its launchpad launch (an alive pump.fun graduate: its pump.fun pool), else the report's own */
  const ageHours = "view" in f && f.ageHours !== null ? f.ageHours : r.launch.known ? r.launch.ageHours : null;
  return { sym, s, statusWord, f, share, newPoolDex, graduated, ageHours };
}

/* the card's text: the fate card's one sentence */
function cardOf(r: Report, d: ReturnType<typeof derive>): TokenCard {
  const { sym, statusWord, f, share, newPoolDex, ageHours } = d;
  const grad = d.graduated;
  const lp = f.launchpad;
  return {
    sym, name: r.name && r.name.replace(/^\$+/, "") !== sym ? r.name : null,
    place: grad && newPoolDex ? `${dexName(lp!)} → ${dexName(newPoolDex)}` : lp ? dexName(lp) : dexName(r.launch.dex),
    age: ageHours === null ? `oldest pool ${new Date(r.launch.oldestAt * 1000).toUTCString().slice(5, 16)}` : `${hrs(ageHours)} old`,
    /* the shared-link card says what the fate card says (14 December 2026): "No real market yet" under 24 h */
    status: f.state === "NO_MARKET_YET" ? "No real market yet" : statusWord === "Never alive" ? "Never had a real market" : statusWord, graduated: grad, sentence: share,
  };
}

const shortAddr = (a: string) => `${a.slice(0, 10)}…${a.slice(-12)}`;
const dayOf = (t: number) => new Date(t * 1000).toUTCString().slice(5, 16);
const shortDay = (iso: string) => new Date(iso).toUTCString().slice(5, 11).replace(/^0/, "");

export default async function TokenPage({ searchParams }: { searchParams: Promise<{ address?: string; coin?: string }> }) {
  const sp = await searchParams;
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  let address = sp.address?.trim();
  if (!address && sp.coin) {
    address = (await mintFromCoin(sp.coin)) ?? undefined;
    if (!address) return <Search def={def} message="This coin has no Solana token address on CoinGecko." />;
  }
  if (!address) return <Search def={def} />;
  const got = await load(address, def, await clientIp());
  if ("limited" in got) return <Search def={def} message={LIMITED[got.limited]} />;
  const { r, stale } = got;
  if ("error" in r) return <Search def={def} message={r.error} />;

  const d = derive(r);
  const { sym, statusWord, f, share } = d;
  const v = r.v2;
  const int = (n: number) => n.toLocaleString("en-US");
  const known = r.launch.known;
  const fateLp = f.launchpad;
  const lpName = fateLp ? dexName(fateLp) : null;
  const dayTrades = v.flow.h24.buys + v.flow.h24.sells;
  const hl = v.halfLife;
  /* from a very small start a percentage misleads (14 December 2026): "1 → 518", as in the live signals */
  const holdersChange = v.holders && v.holders.chart.length > 1 ? { pct: v.holders.chart.at(-1)!.n / v.holders.chart[0].n - 1, days: Math.round((v.holders.chart.at(-1)!.t - v.holders.chart[0].t) / 86_400) } : null;
  const authority = (x: unknown) => (x === "no" || x === null ? "none" : x === "yes" ? "active" : null);
  const mint = authority(v.mint), freeze = authority(v.freeze);
  const DIST = ["var(--acc)", "color-mix(in oklch, var(--acc) 70%, transparent)", "color-mix(in oklch, var(--acc) 45%, transparent)", "color-mix(in oklch, var(--acc) 22%, transparent)"];
  const WINDOW = { m5: "5 min", h1: "1 hour", h6: "6 hours", h24: "24 hours" } as const;
  /* whole dollars from $100 up (the traders table is narrow) */
  const signedUsd = (n: number) => `${n < 0 ? "−" : "+"}${Math.abs(n) >= 100 && Math.abs(n) < 1000 ? `$${Math.round(Math.abs(n))}` : usd(Math.abs(n))}`;
  const grad = d.graduated;
  /* the chip under the name: launchpad and age; a graduate's route; no launch we can place: the oldest top pool's date */
  /* an established token (14 December 2026, Matej): what makes it established, not its oldest pool's date */
  const listing = f.state === "ESTABLISHED" && r.listing ? ["Listed on CoinGecko", r.listing.rank ? `rank #${int(r.listing.rank)}` : null, r.listing.marketCap ? `${usd(r.listing.marketCap)} market cap` : null].filter(Boolean).join(" · ") : null;
  const chip = listing ? listing : grad ? `${lpName}${d.newPoolDex ? ` → ${dexName(d.newPoolDex)}` : ""} · ${d.ageHours !== null ? `${hrs(d.ageHours)} old` : "graduated"}`
    : known ? `${lpName ?? dexName(r.launch.dex)} · ${hrs(r.launch.ageHours)} old` : `oldest pool ${dayOf(r.launch.oldestAt)}`;
  const chipWhy = known || listing ? null : "The launch pool is not among the top pools CoinGecko lists, and old pools often carry the date CoinGecko re-indexed them. So there is no age and no launch curve to compare with; this is the date of the oldest top pool.";
  const ctx: FateContext = {
    sym, lpName, defName: defLabel(def),
    defBar: `$${DEFINITIONS[def].minVolumeUsd.toLocaleString("en-US")} volume and ${DEFINITIONS[def].minTrades} traded minutes`,
    sampleSpan: r.sampleDays ? `launched ${shortDay(r.sampleDays.first)} to ${shortDay(r.sampleDays.last)}` : null,
    ageText: d.ageHours !== null ? hrs(d.ageHours) : null,
    oldestPool: d.ageHours === null ? dayOf(r.launch.oldestAt) : null,
    hourTrades: v.flow.h1.buys + v.flow.h1.sells,
    holdersNow: v.holders?.count ?? null,
    volumeSpark: v.week.slice(-72).map((c) => c.volume),
    holdersSpark: v.holders?.chart.map((p) => p.n) ?? [],
  };
  const onlyPool = r.pools.length === 1 ? r.pools[0] : null;
  const onCurve = !!onlyPool && LAUNCHPAD_DEXES.has(onlyPool.dex);
  const tradersCard = !!v.traders;
  const holdersHistory = !!v.holders && v.holders.chart.length > 1;
  /* no empty boxes, and never a chart of two points (14 December 2026): a life with too few traded candles is one line */
  const lv = r.lifeView;
  const priceEmpty = !!lv && lv.points.length < LIFE_MIN_POINTS;
  const lifeStep = lv ? ({ 60: "minute", 300: "5-minute", 900: "15-minute", 1800: "30-minute", 3600: "hourly", 14_400: "4-hour", 86_400: "daily" } as Record<number, string>)[lv.step] ?? "" : "";
  const priceLine = !lv ? "" : lv.points.length === 0 ? `CoinGecko returns no traded candles for ${sym} since ${lv.from}.`
    : `Too few trades for a chart: ${sym} traded in ${lv.points.length} ${lifeStep} candle${lv.points.length === 1 ? "" : "s"} since ${lv.from}${lv.diedAt !== null ? `, and died ${hrs((lv.diedAt - lv.start) / 3600)} after it` : ""}.`;
  const flowEmpty = dayTrades === 0;

  const faq = [
    { q: "What does the card at the top say?", a: <p>{`What happened to tokens like this one in our daily sample of new launches, in one of these states: alive and young (its launchpad's curve from its age on), dead (how many of its launchpad's launches were dead by the same age), no real market yet (under 24 h old: the share of its launchpad's launches that ever got one), never alive (24 h or older), graduated (what graduates did after moving to a new pool) or established (older than our curves, or not a new launch). Counts are written as on Odds: "24 in 100" from ${MIN_ALIVE} tokens, "k of n" below that, and a curve is drawn only where ${MIN_ALIVE} or more tokens are alive.`}</p> },
    { q: "What is the GT Score?", a: <p>{`${GT_SCORE_TEXT} Here the score is read live from Token Info and placed in the Odds bands, which were measured at launch.`}</p> },
    { q: "How is “still alive a day later” worked out?", a: <p>{`From our daily sample of the same launchpad: of the sampled tokens alive at this token's age (whole hours) that were read long enough after creation to reach a day later, how many were still alive then, as k of n. The curve has a point every hour up to 24 h and every day after that, so for a token under a day old the later age is the next day on the curve, and the sentence names it. The remaining half-life is read on the launchpad's Kaplan–Meier curve: the age at which half of the tokens alive at its age were dead, between grid hours by a straight line.`}</p> },
    { q: "What is the volume half-life?", a: <p>{`We add up the hourly volume of its top pools (${v.hourPools.join(", ") || "none"}) and fit a straight line through the logarithm of each of the last 72 complete hours that had trades. If the line slopes down and at least ${HALF_LIFE_MIN_POINTS} hours had trades, the half-life is how long hourly volume takes to halve at that pace. It describes the last three days, not the future, and it is not measured against outcomes.`}</p> },
    { q: "Where do buys, sells and holders come from?", a: <p>Buys, sells, buyers and sellers per window are CoinGecko&apos;s counts for each of its top pools, added up (a wallet that trades in two pools counts in both). Holders, their trend and the distribution come from CoinGecko Token Info and its holders chart. Top traders are CoinGecko&apos;s top 50 wallets by realized PnL, where CoinGecko has them; &ldquo;fully exited&rdquo; means no balance left.</p> },
    { q: "How is this token's own status measured?", a: <p>{`Live, from minute candles of its launch pool${r.pools.length > 1 ? " and its most liquid pool" : ""}, by the same rule as the survival curves. Buyers are not visible in candles, so the buyer condition is not checked here. A token whose own pools show the definition's volume and trades in the last 24 h, still trading at its hourly pace in the last 6 h, is never called dead.`}</p> },
    { q: "Is this a forecast?", a: <p>No. Every number is a record of what happened: this token&apos;s own trades, and what happened to tokens like it in our sample. Not financial advice.</p> },
    { q: "How fresh is the report?", a: <p>{`Read live: ${v.calls} CoinGecko calls for this report (token and pools, Token Info, holders chart, top traders, minute and hourly candles${v.peak?.source === "ath" ? ", the coin's all-time high" : ""}). The card at the top reads our sample and Odds from our own database, no call. A response is reused for at most 60 seconds and never after that.`}</p> },
  ].filter((q) => ("view" in f && f.view === "curve") || !/a day later/.test(q.q));

  return (
    <div className="content dz tk2 tk3">
      <CheckToken nav />
      {stale && <div className="tk-stale" role="status"><b>{LIMITED[stale.why]}</b><span>{`This is the report we read ${Math.max(1, Math.round((renderedAt() - stale.at) / 60_000))} min ago, not a live one.`}</span></div>}
      {/* a) header (design: logo, symbol, name, price, 24 h; launchpad chip and address; Share on X, Copy address) */}
      <header className="tk3-head">
        <div className="tk3-id">
          <TokenLogo src={r.image} symbol={sym} size={56} />
          <div className="tk3-id-text">
            <div className="tk3-title">
              <h1 className="page-title">${sym}</h1>
              {r.name && r.name.replace(/^\$+/, "") !== sym && <span className="tk3-name">{r.name}</span>}
              {r.priceUsd !== null && <span className="tk3-price">{priceText(r.priceUsd)}</span>}
              {/* no trade in 24 h: no 24 h change (CoinGecko's 0.0% only means no new price) */}
              {v.change24 !== null && dayTrades > 0 ? <span className={`tk2-ch ${v.change24 >= 0 ? "up" : "down"}`}>{`${v.change24 >= 0 ? "+" : "−"}${Math.abs(v.change24).toFixed(1)}% 24h`}</span> : <span className="tk2-ch">– 24h</span>}
            </div>
            <div className="tk3-meta">
              <span className="tk3-chip">{fateLp && LAUNCHPAD_DEXES.has(fateLp) ? <LaunchpadMark id={fateLp} size={12} /> : null}<span className="tk3-chip-t">{chip}</span>{chipWhy && <Info text={chipWhy} />}</span>
              <span className="mono tk2-addr" title={r.address}>{shortAddr(r.address)}</span>
            </div>
          </div>
        </div>
        <div className="tk3-actions">
          <a className="btn btn-sol" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(`${share} Data by CoinGecko API, via Solankos`)}&url=${encodeURIComponent(`${siteUrl()}/token?address=${r.address}&def=${def}`)}`} target="_blank" rel="noopener">Share on X</a>
          <CopyButton text={r.address} />
        </div>
      </header>

      {/* b) the fate card (lib/core/fate.ts, components/FateCard.tsx) */}
      <FateCard fate={f} ctx={ctx} statusText={statusWord} />

      {/* c) Details: the live modules; a module with no data is one line */}
      <div className="tk3-details-head"><b>Details</b><span>live market data · CoinGecko on-chain</span></div>
      <div className="tk3-row2" style={priceEmpty || flowEmpty ? { gridTemplateColumns: "minmax(0, 1fr)" } : undefined}>
        {!priceEmpty && <section className="panel panel-pad tk2-panel">
          <PriceVolume week={v.week} month={v.month} pool={v.topPool} fitFrom={hl.from} fitTo={hl.to} sym={sym} ageHours={known ? r.launch.ageHours : null} life={lv}
            info={`Price: the top pool (${v.hourPools[0] ?? "none"}), close per candle. Volume: 7D adds up the top pools (${v.hourPools.join(", ") || "none"}) per hour; 30D (4 h) and ALL (daily) are the top pool only.`} />
        </section>}
        {!flowEmpty && <section className="panel panel-pad tk2-panel">
          <b style={{ display: "inline-flex", alignItems: "center" }}>Buy / sell pressure<Info text="CoinGecko's buys, sells, buyers and sellers for each of the token's top pools, added up (a wallet that trades in two pools counts in both)." /></b>
          {FLOW_WINDOWS.map((w) => {
            const x = v.flow[w], all = x.buys + x.sells;
            return (
              <div key={w} className="tk2-flow">
                <div className="tk2-flow-top"><span className="kicker">{WINDOW[w]}</span><span className="kpi-sub">{`${int(x.buyers)} buyers · ${int(x.sellers)} sellers`}</span></div>
                <div className="tk2-flow-bar" role="img" aria-label={`${WINDOW[w]}: ${int(x.buys)} buys, ${int(x.sells)} sells`}>
                  {all > 0 ? <><span style={{ flex: x.buys, background: "var(--up)" }} /><span style={{ flex: x.sells, background: "var(--down)" }} /></> : <span style={{ flex: 1, background: "var(--chip)" }} />}
                </div>
                <div className="tk2-flow-top mono"><span className="up">{`${int(x.buys)} buys`}</span><span className="down">{`${int(x.sells)} sells`}</span></div>
              </div>
            );
          })}
        </section>}
      </div>
      {priceEmpty && <div className="tk3-line"><b>Price and volume</b><span>{priceLine}</span></div>}
      {flowEmpty && <div className="tk3-line"><b>Buy / sell pressure</b><span>No buys or sells in the last 24 hours in its top pools.</span></div>}

      <div className="tk3-row3" style={tradersCard ? undefined : { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))" }}>
        <section className="panel panel-pad tk2-panel">
          <b style={{ display: "inline-flex", alignItems: "center" }}>Holders<Info text="Holder count and the share of supply held by the largest wallets (top 10, 11–20, 21–40, the rest): CoinGecko Token Info. The trend: CoinGecko's holders chart, one point a day." /></b>
          {v.holders ? (
            <>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <span className="tk2-num">{int(v.holders.count)}</span>
                {holdersChange && <span className={`kpi-sub ${holdersChange.pct >= 0 ? "up" : "down"}`}>{v.holders.chart[0].n < HOLDERS_SMALL_START ? `${int(v.holders.chart[0].n)}\u00a0→\u00a0${int(v.holders.chart.at(-1)!.n)} in ${holdersChange.days} d` : `${holdersChange.pct >= 0 ? "+" : "−"}${Math.abs(holdersChange.pct * 100).toFixed(1)}% in ${holdersChange.days} d`}</span>}
              </div>
              {holdersHistory && <HoldersLine points={v.holders.chart} label={`$${sym} holders per day`} />}
              {v.holders.dist.length > 0 && (
                <>
                  <div className="tk2-dist" role="img" aria-label={v.holders.dist.map((d) => `${d.label} ${d.pct.toFixed(1)}%`).join(", ")}>
                    {v.holders.dist.map((d, k) => <span key={d.label} title={`${d.label}: ${d.pct.toFixed(1)}% of supply`} style={{ flex: Math.max(d.pct, 0.5), background: DIST[k] }} />)}
                  </div>
                  <div className="tk2-legend">{v.holders.dist.map((d, k) => <span key={d.label}><i style={{ background: DIST[k] }} />{`${d.label} ${d.pct.toFixed(1)}%`}</span>)}</div>
                </>
              )}
            </>
          ) : <p className="kpi-sub" style={{ margin: 0 }}>CoinGecko has no holder data for this token yet.</p>}
          {(mint === "active" || freeze === "active") && (
            <div className="tk2-chips">
              {mint === "active" && <span className="tk2-warn">Mint authority active<Info text="Someone can still mint new tokens, so the supply can grow (CoinGecko Token Info)." /></span>}
              {freeze === "active" && <span className="tk2-warn">Freeze authority active<Info text="Someone can still freeze holders' token accounts, so they could not sell (CoinGecko Token Info)." /></span>}
            </div>
          )}
        </section>
        <section className="panel panel-pad tk2-panel">
          <b>Liquidity</b>
          <div className="tk3-two">
            <div className="tk2-stat"><span className="kicker" style={{ display: "inline-flex", alignItems: "center" }}>{onCurve ? "In bonding curve" : "Total, all pools"}{!onCurve && v.liquidityFrom !== "total" && <Info text={v.liquidityFrom === "poolsOverTotal" ? `CoinGecko's total for the token (${usd(v.liquidityTotal ?? 0)}) is less than its largest pool, so this is the sum of the top pools it lists.` : "CoinGecko gives no total for the token, so this is the sum of the top pools it lists."} />}</span><span className="tk2-num">{usd(v.liquidity)}</span></div>
            {r.fdvUsd ? <div className="tk2-stat"><span className="kicker" style={{ display: "inline-flex", alignItems: "center" }}>Liquidity / FDV{v.liquidity > r.fdvUsd && <Info text={`CoinGecko gives a liquidity (${usd(v.liquidity)}) above the token's FDV (${usd(r.fdvUsd)}), so the exact ratio, ${((v.liquidity / r.fdvUsd) * 100).toFixed(2)}%, is CoinGecko's data, not a real share over 100%; we show it as about 100%.`} />}</span><span className="tk2-num">{v.liquidity > r.fdvUsd ? "≈100%" : `${((v.liquidity / r.fdvUsd) * 100).toFixed(2)}%`}</span></div> : <span className="kpi-sub">no FDV from CoinGecko</span>}
          </div>
          {r.curveFilled !== null && (
            <div className="tk3-fill">
              <div className="tk3-fill-top"><span>Bonding curve filled</span><span className="mono">{`${Math.round(r.curveFilled)}%`}</span></div>
              <div className="tk3-fill-bar" role="img" aria-label={`Bonding curve ${Math.round(r.curveFilled)}% filled`}><i style={{ width: `${Math.max(0, Math.min(100, r.curveFilled))}%` }} /></div>
              <span className="kpi-sub">{`graduates${r.launch.dex === "pump-fun" ? " to PumpSwap" : ""} at 100%${r.fdvUsd ? ` · FDV ${usd(r.fdvUsd)}` : ""} · CoinGecko Token Info`}</span>
            </div>
          )}
        </section>
        {tradersCard && v.traders && (
          <section className="panel panel-pad tk2-panel">
            {/* 14 December 2026 (Matej): no "in profit": CoinGecko ranks these wallets by profit, so nearly all are in profit */}
            <b style={{ display: "inline-flex", alignItems: "center" }}>{`Top ${v.traders.n} trader${v.traders.n === 1 ? "" : "s"} by realized profit`}<Info text="CoinGecko's top wallets for this token, ranked by realized profit. Fully exited: no balance left. Holds: balance as a share of the tokens it bought." /></b>
            <div className="tk3-two">
              <div className="tk2-stat"><span className="kicker">Fully exited</span><span className="tk2-num">{`${v.traders.exited} of ${v.traders.n}`}</span></div>
            </div>
            <table className="table tk2-traders">
              <thead><tr><th>Wallet</th><th>PnL</th><th>Holds</th></tr></thead>
              <tbody>{v.traders.rows.map((w) => (<tr key={w.address} style={{ cursor: "default" }}><td className="mono">{`${w.address.slice(0, 4)}…${w.address.slice(-4)}`}</td><td>{signedUsd(w.pnl)}</td><td>{w.holds === null ? "–" : `${Math.round(w.holds * 100)}%`}</td></tr>))}</tbody>
            </table>
          </section>
        )}
      </div>

      {/* collapsed modules: one line each (no empty boxes) */}
      {!tradersCard && <div className="tk3-line"><b>Top traders</b><span>CoinGecko lists no top traders for this token.</span></div>}
      {v.holders && !holdersHistory && <div className="tk3-line"><b>Holders history</b><span>{`CoinGecko's daily holder count has no history for it yet. Count today: ${int(v.holders.count)} wallets.`}</span></div>}
      {onlyPool ? (
        <div className="tk3-line"><b>Pools</b><span>{onCurve ? `Only the ${dexName(onlyPool.dex)} bonding curve so far.${onlyPool.dex === "pump-fun" ? " DEX pools appear after graduation." : ""}` : `Only one pool: ${onlyPool.name} on ${dexName(onlyPool.dex)}.`} <a className="tk3-gt" href={`https://www.geckoterminal.com/solana/pools/${onlyPool.address}`} target="_blank" rel="noopener" aria-label={`${onlyPool.name} on GeckoTerminal (opens in a new tab)`}>GeckoTerminal ↗</a></span></div>
      ) : (
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title" style={{ display: "inline-flex", alignItems: "center" }}>Pools<Info text="The token's top pools on Solana where it is the base token, read live from CoinGecko. GeckoTerminal ↗ opens a pool there." /></h2></div>
          <div className="tbl-scroll"><table className="table tk2-pools" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Pool</th><th>DEX</th><th>Liquidity</th><th>24h volume</th><th>24h trades</th></tr></thead>
            <tbody>{r.pools.map((p) => (<tr key={p.address}><td><div className="tk2-pool-cell"><span className="tk2-pool-name"><TokenLogo src={r.image} symbol={sym} size={18} />{p.name}</span><a className="tk3-gt tk3-gt-sm" href={`https://www.geckoterminal.com/solana/pools/${p.address}`} target="_blank" rel="noopener" aria-label={`${p.name} on GeckoTerminal (opens in a new tab)`}>GeckoTerminal ↗</a></div></td><td style={{ textAlign: "left" }}>{dexName(p.dex)}</td><td>{usd(p.reserve)}</td><td>{usd(p.volume24)}</td><td>{p.tx24.toLocaleString("en-US")}</td></tr>))}</tbody>
          </table></div>
        </section>
      )}
      <Faq title="About Token report" items={faq} />
      <footer className="src">{`Data: CoinGecko on-chain API (token, pools, Token Info, holders chart, top traders, minute and hourly OHLCV)${v.peak?.source === "ath" ? " and the coin's all-time high" : ""} · status by Solankos, fate and traits from the Solankos sample and Odds (${defLabel(def)}) · read live, ${v.calls} CoinGecko calls · not financial advice.`}</footer>
    </div>
  );
}
