import { LaunchpadLabel } from "@/components/LaunchpadMark";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { CheckToken } from "@/components/CheckToken";
import { CopyButton } from "@/components/CopyButton";
import { MiniCurve } from "@/components/MiniCurve";
import { TokenLogo } from "@/components/TokenLogo";
import { Faq } from "@/components/Faq";
import { SurvivalChart } from "@/components/SurvivalChart";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { MIN_ALIVE, observedFor } from "@/lib/core/best";
import { countsText, gridLabel } from "@/lib/core/outlook";
import { defFrom } from "@/lib/server/overview";
import { allowReport, mintFromCoin, tokenReport } from "@/lib/server/token";
import { launchpadName } from "@/lib/launchpads";
import { dexName } from "@/lib/core/pools";
import { defLabel } from "@/lib/core/survival-rules";

export const metadata: Metadata = { title: "Token report" };
export const dynamic = "force-dynamic";

const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(3)}`);

/* "6 h later", "2 days later" */
const later = (h: number) => (h < 48 ? `${h} h` : `${+(h / 24).toFixed(1)} days`);

/* The start page (Matej, 8 December 2026): no calls, everything from the cache (scripts/pulse/cache.ts tokenStart) */
type StartCard = { address: string | null; image: string | null; symbol: string; launchpad: string; createdAt: string; readAt: string; status: "alive" | "dead" | "never"; lifetimeHours: number | null; graduated: boolean };
type Start = { computedAt: string; cards: StartCard[]; fresh: StartCard | null; graduated: StartCard | null };
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const STATUS = { alive: "Alive", dead: "Dead", never: "Never alive" } as const;
/* the time of this request (the page is dynamic): ages count from launch to now */
const renderedAt = () => Date.now();

async function Search({ message, def }: { message?: string; def: "strict" | "default" }) {
  const start = await cached<Start>(`token-start:${def}`);
  const now = renderedAt();
  const age = (iso: string) => hrs((now - Date.parse(iso)) / 3_600_000);
  const tries = [
    start?.fresh?.address ? { href: `/token?address=${start.fresh.address}`, symbol: start.fresh.symbol, image: start.fresh.image, note: "fresh pump.fun launch" } : null,
    start?.graduated?.address ? { href: `/token?address=${start.graduated.address}`, symbol: start.graduated.symbol, image: start.graduated.image, note: "graduated pump.fun token" } : null,
    { href: `/token?address=${BONK}`, symbol: "BONK", image: null, note: "well-known memecoin" },
  ].filter((x) => x !== null);
  return (
    <div className="content dz">
      <header className="page-head"><div><h1 className="page-title">Token report</h1><p className="page-sub">Paste any Solana token address: we measure it live by the same rules as the survival curves and place it on its launchpad&apos;s curve.</p></div></header>
      <section className="panel panel-pad tk-start">
        <CheckToken hero button="Open token report" />
        {message && <p className="err" role="alert" style={{ margin: 0 }}>{message}</p>}
        <div className="tk-try">
          <span className="kicker">Try one</span>
          {tries.map((t) => (
            <Link key={t.href} href={t.href} className="btn tk-try-btn"><TokenLogo src={t.image} symbol={t.symbol} size={18} /><b>{t.symbol}</b><span>{t.note}</span></Link>
          ))}
        </div>
      </section>
      {start && start.cards.length > 0 && (
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="section-head"><h2 className="section-title">From today&apos;s sample</h2><Info text={`The newest tokens of our daily random sample (every capture window of the last ~24 h, PumpSwap left out). Status at our last read, by the ${defLabel(def)} definition; age from launch to now. Open one for its live report.`} /></div>
          <div className="tk-cards">
            {start.cards.filter((c) => c.address).map((c) => (
              <Link key={c.address} href={`/token?address=${c.address}`} className="tk-card">
                <span className="tk-card-top"><TokenLogo src={c.image} symbol={c.symbol} size={28} /><b className="tk-sym">{c.symbol}</b></span>
                <span className="tk-lp"><LaunchpadLabel id={c.launchpad} size={13} />{c.graduated ? " · graduated" : ""}</span>
                <span className="tk-card-foot"><span className={`tk-status tk-${c.status}`}>{STATUS[c.status]}</span><span className="mono">{`age ${age(c.createdAt)}`}</span></span>
              </Link>
            ))}
          </div>
          <span className="src">{`status at our last read · ${defLabel(def)} definition · sample updated ${new Date(start.computedAt).toUTCString().slice(5, 22)} UTC`}</span>
        </section>
      )}
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span className="kicker">What you get</span>
        <div className="tk-get">
          <div><b>Status</b><span>Alive, dead or never alive, by the survival definition you chose, from live minute candles.</span></div>
          <div><b>Its cohort</b><span>How tokens of the same launchpad in our sample fared at this age, and later.</span></div>
          <div><b>Peak since minutes 5–15</b><span>Its highest held price against the price of minutes 5–15, the Odds rule.</span></div>
          <div><b>Pools</b><span>Its top pools on Solana: DEX, liquidity, 24 h volume and trades.</span></div>
        </div>
      </section>
      <p className="kpi-sub">Each report is read live (a few CoinGecko calls). Data by CoinGecko API.</p>
    </div>
  );
}

export default async function TokenPage({ searchParams }: { searchParams: Promise<{ address?: string; coin?: string }> }) {
  const sp = await searchParams;
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  let address = sp.address?.trim();
  if (!address && sp.coin) {
    address = (await mintFromCoin(sp.coin)) ?? undefined;
    if (!address) return <Search def={def} message="This coin has no Solana token address on CoinGecko." />;
  }
  if (!address) return <Search def={def} />;
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowReport(ip)) return <Search def={def} message="Too many reports from this address in 10 minutes. Try again shortly." />;
  const r = await tokenReport(address, def);
  if ("error" in r) return <Search def={def} message={r.error} />;

  const lp = r.launch.launchpadId ? launchpadName(r.launch.launchpadId) : null;
  const cohortName = lp ? `${lp} tokens` : "tokens of this launchpad";
  const s = r.status;
  /* A token older than the curves (7 days) gets neither card unless it has a value, rather than two "–" (Matej,
   * 8 December 2026); a young one keeps them, with the reason under the "–". */
  const known = r.launch.known;
  const old = !known || r.launch.ageHours >= 168;
  const showCohort = known && (!!r.cohort?.atAge || !old);
  const showPeak = known && (!!r.multiple || !old);
  /* Launch pool not among the top pools (8 December 2026): no age anywhere, dates instead */
  const utc = (t: number) => `${new Date(t * 1000).toUTCString().slice(5, 22)} UTC`;
  const day = (t: number) => new Date(t * 1000).toUTCString().slice(5, 16);
  /* the outlook (alive tokens only): S(A + h) / S(A) on the cohort's curve, A = the grid hour at its age */
  const ol = r.outlook;
  const sinceGrad = r.graduated ? " since graduation" : "";
  const atA = (a: number) => (a === 0 ? `Of ${cohortName} that had a real market` : `Of ${cohortName} still alive at ${gridLabel(a)}${sinceGrad}`);
  const ageNote = ol ? (Math.abs(r.launch.ageHours - ol.from) > 0.05 ? ` (this token: ${hrs(r.launch.ageHours)}${sinceGrad}; the curve is read on whole hours)` : "") : "";
  const headline = !known && s.everAlive
    ? (s.alive
      ? { big: "Alive", text: "It still trades. Its launch pool is not among the top pools CoinGecko lists for it, so its age is not known and there is no launchpad cohort to compare with." }
      : { big: "Dead", text: `Its last real trade was on ${utc(s.lastRealAt)}. Its launch pool is not among its top pools, so its age is not known.` })
    : !s.everAlive
    ? { big: "Never alive", text: `This token never had a real market by the ${defLabel(def)} definition${r.cohort ? `, like ${(100 - r.cohort.everAlivePct).toFixed(0)}% of sampled ${cohortName}` : ""}.` }
    : s.alive
      ? (ol?.kind === "ok"
        ? { big: pct(ol.head.share), text: `${atA(ol.from)}${ageNote}, ${pct(ol.head.share)} were still alive ${later(ol.to - ol.from)} later (${countsText(ol.head)}).` }
        : ol?.kind === "tooFew"
          ? { big: "–", text: `${atA(ol.from)}${ageNote}: too few tokens observed this long yet (${ol.k} alive at ${gridLabel(ol.at)}${sinceGrad} so far).` }
          : { big: "Alive", text: lp ? `No ${cohortName} curve to compare with yet.` : `It still trades at ${hrs(r.launch.ageHours)}. We don't sample this launchpad yet, so there is no cohort to compare with.` })
      : { big: `Died at ${hrs(s.lifetimeHours)}`, text: `Its last real trade came ${hrs(s.lifetimeHours)} after ${r.graduated ? "graduation" : "launch"}${r.cohort?.atDeath ? `; ${pct(r.cohort.atDeath.share)} of ${cohortName} were still alive at that age` : ""}.` };
  const share = `${r.symbol}: ${headline.big} ${headline.text} (${defLabel(def)} definition). Data by CoinGecko API, via Solana Pulse`;

  const faq = [
    { q: "How is “X% were still alive later” worked out?", a: <p>{`From our daily sample of the same launchpad: of the sampled tokens alive at this token's age (whole hours${sinceGrad}) that were read long enough after creation to reach the later age, the share that was still alive then: k of n, with a 95% Wilson interval on the same counts. One launchpad, so no weights. A later age is shown only with at least ${MIN_ALIVE} tokens alive.`}</p> },
    { q: "Is this a forecast?", a: <p>No. It is a record of what happened to tokens like this one in our sample, with no adjustment for this token&apos;s own holders, developer or traits.</p> },
    { q: "Why is there no cohort for a graduated pump.fun token?", a: <p>When a pump.fun token graduates it moves to a PumpSwap pool, and its age here counts from that pool&apos;s creation. Most new PumpSwap pools in our sample are not graduated pump.fun tokens, so they are no cohort of graduates. We don&apos;t have a reliable cohort for graduated tokens yet, so the report shows no comparison or outlook for them.</p> },
    { q: "Why is there no age for some tokens?", a: <p>The age counts from the launch pool. For old tokens that pool is often no longer among the top pools CoinGecko lists, and many old pools carry the date CoinGecko re-indexed them. So when the oldest top pool is not a launchpad&apos;s, the report shows that pool&apos;s date instead of an age, and the status without an age. A graduated pump.fun token shows its graduation only when CoinGecko gives the graduation time.</p> },
    { q: "Why does it say “too few tokens observed this long yet”?", a: <p>{`A share needs at least ${MIN_ALIVE} sampled tokens alive at that age. The daily capture started on 1 Dec 2026, so older ages fill in as the sample ages${r.cohort?.observedHours ? ` (${observedFor(r.cohort.observedHours)})` : ""}.`}</p> },
    { q: "How is this token's own status measured?", a: <p>{`Live, from minute candles of its launch pool${r.pools.length > 1 ? " and its most liquid pool" : ""}, by the same rule as the curves. Buyers are not visible in candles, so the buyer condition is not checked here. A token whose own pools show the definition's volume and trades in the last 24 h, still trading at its hourly pace in the last 6 h, is never called dead.`}</p> },
    { q: "How fresh is the report?", a: <p>Read live: the token, its pools, Token Info and its minute candles (a few CoinGecko calls). Responses are reused for at most 60 seconds and never after that.</p> },
    { q: "Where does the data come from?", a: <p>The token, its pools and its minute candles come from the CoinGecko on-chain API, read live. The comparison curve comes from our daily random sample of new tokens of the same launchpad.</p> },
  ];
  return (
    <div className="content dz">
      <header className="page-head">
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <TokenLogo src={r.image} symbol={r.symbol} size={44} />
          <div>
            <h1 className="page-title">${r.symbol} <span style={{ fontSize: 15, color: "var(--dim)", fontWeight: 400 }}>{r.name}</span></h1>
            <p className="page-sub mono" style={{ fontSize: 12 }}>{r.address}</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
          <a className="btn btn-sol" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(share)}`} target="_blank" rel="noopener">Share on X</a>
          <CopyButton text={r.address} />
        </div>
      </header>

      <div className="panel">
        <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
          {!known ? (
            <div className="kpi"><span className="kicker">Launch<Info text="Its launch pool is not among the top pools CoinGecko lists for this token (common for old tokens), so we don't know when or where it launched." /></span><span className="kpi-value" style={{ fontSize: 17 }}>Not known</span><span className="kpi-sub">launch pool not among its top pools</span></div>
          ) : r.graduated ? (
            <div className="kpi"><span className="kicker">Launch · graduated</span><span className="kpi-value" style={{ fontSize: 17 }}>pump.fun → PumpSwap</span><span className="kpi-sub">graduated {new Date(r.launch.createdAt * 1000).toUTCString().slice(5, 22)} UTC{r.graduated.launchedAt ? ` · launched ${new Date(r.graduated.launchedAt * 1000).toUTCString().slice(5, 22)} UTC` : ""}</span></div>
          ) : (
            <div className="kpi"><span className="kicker">Launch</span><span className="kpi-value" style={{ fontSize: 17 }}>{lp ?? dexName(r.launch.dex)}</span><span className="kpi-sub">{new Date(r.launch.createdAt * 1000).toUTCString().slice(5, 22)} UTC{!lp ? " · not a sampled launchpad" : ""}</span></div>
          )}
          {!known ? (
            <div className="kpi"><span className="kicker">Oldest pool<Info text="Creation date of the oldest of its top pools. It is not the launch: older pools are no longer among the top pools, and CoinGecko dates many old pools to their re-indexing." /></span><span className="kpi-value" style={{ fontSize: 17 }}>{day(r.launch.oldestAt)}</span><span className="kpi-sub">{s.tradedMinutes.toLocaleString("en-US")} traded minutes{s.complete ? "" : " (recent part only)"}</span></div>
          ) : <div className="kpi"><span className="kicker">{r.graduated ? "Age since graduation" : "Age"}{r.graduated && <Info text="Its age counts from the PumpSwap pool's creation, not from the pump.fun launch. We don't have a reliable cohort for graduated tokens yet." />}</span><span className="kpi-value">{hrs(r.launch.ageHours)}</span><span className="kpi-sub">{s.tradedMinutes.toLocaleString("en-US")} traded minutes{s.complete ? "" : " (recent part only)"}</span></div>}
          <div className="kpi"><span className="kicker">Status · {defLabel(def)}<Info text="Alive: a real trade (definition met in 24 h, still trading at its hourly pace) within the last 6 hours." /></span><span className={`kpi-value ${s.alive ? "up" : "down"}`}>{s.alive ? "Alive" : s.everAlive ? "Dead" : "Never alive"}</span><span className="kpi-sub">{!known ? (s.alive ? "real trading in the last 6 h" : s.everAlive ? `last real trade ${utc(s.lastRealAt)}` : "no 24 h window met the definition") : s.byPools ? "its pools traded in the last 24 h" : s.alive ? "real trading in the last 6 h" : s.everAlive ? `last real trade at ${hrs(s.lifetimeHours)}` : "no 24 h window met the definition"}</span></div>
          {showCohort && <div className="kpi"><span className="kicker">Cohort alive at this age</span><span className="kpi-value">{r.cohort?.atAge ? pct(r.cohort.atAge.share) : "–"}</span><span className="kpi-sub">{r.cohort?.atAge?.n !== undefined ? `${r.cohort.atAge.k} of ${r.cohort.atAge.n} ${cohortName} read this long after ${r.graduated ? "graduation" : "launch"}` : r.cohort ? `${cohortName}, sample n=${r.cohort.pools.toLocaleString("en-US")}` : r.graduated ? "no reliable cohort for graduated tokens yet" : "launchpad not sampled"}</span></div>}
          {showPeak && <div className="kpi"><span className="kicker">Peak since minutes 5–15<Info text="Highest price that held for two traded minutes, against the volume-weighted price of minutes 5–15 (the Odds rule)." /></span><span className="kpi-value">{r.multiple ? `${r.multiple.toFixed(1)}×` : "–"}</span><span className="kpi-sub">{r.multiple ? "from the minute 5–15 price" : s.complete ? "no trade in minutes 5–15" : "history too long to read here"}</span></div>}
          <div className="kpi"><span className="kicker">Price · FDV</span><span className="kpi-value" style={{ fontSize: 17 }}>{usd(r.priceUsd)}</span><span className="kpi-sub">FDV {usd(r.fdvUsd)}</span></div>
        </div>
      </div>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10, boxShadow: "inset 0 2px 0 0 var(--acc)" }}>
        <p style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em" }}>
          <span style={{ background: "var(--sol-gradient)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{headline.big}</span>
          {s.alive && ol?.kind === "ok" && <span className="mono" style={{ fontSize: 14, fontWeight: 500, color: "var(--text2)", letterSpacing: 0, marginLeft: 12 }}>{countsText(ol.head)}</span>}
        </p>
        <p className="section-note" style={{ margin: 0, fontSize: 15 }}>{headline.text}</p>
        {!known ? null : r.graduated ? <span className="kpi-sub">We don&apos;t have a reliable cohort for graduated tokens yet.</span> : !lp && (s.everAlive && !s.alive || !s.everAlive) && <span className="kpi-sub">We don&apos;t sample this launchpad yet, so there is no cohort to compare with.</span>}
        {ol?.kind === "ok" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 18, marginTop: 6 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 1, background: "var(--line)", border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
              {ol.horizons.map((h) => (
                <div key={h.to} style={{ background: "var(--panel)", padding: "12px 16px", display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                    <span className="kicker">Alive {later(h.after)} later <span style={{ textTransform: "none" }}>(at {gridLabel(h.to)}{sinceGrad}{` · ${countsText(h)}`})</span></span>
                    <div style={{ height: 6, borderRadius: 3, background: "var(--chip)" }}><div style={{ height: "100%", borderRadius: 3, width: `${Math.max(1, h.share * 100)}%`, background: "var(--sol-gradient)" }} /></div>
                  </div>
                  <span style={{ fontSize: 22, fontWeight: 600, minWidth: 64, textAlign: "right" }}>{pct(h.share)}</span>
                </div>
              ))}
              <div style={{ background: "var(--panel)", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
                <span className="kicker">Half of the cohort gone after</span>
                <span style={{ fontSize: 17, fontWeight: 600 }}>{ol.halfGone ? later(ol.halfGone.after) : "–"}</span>
              </div>
              <div style={{ background: "var(--panel)", padding: "8px 16px" }} className="kpi-sub">{ol.halfGone ? `By ${gridLabel(ol.halfGone.at)}${sinceGrad}, at most half of those alive at ${gridLabel(ol.from)} were still alive.` : `More than half were still alive at ${gridLabel(ol.to)}${sinceGrad}, the last age with ${MIN_ALIVE}+ tokens alive.`}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <b style={{ fontSize: 14, display: "inline-flex", alignItems: "center" }}>The cohort from this age on<Info text={`Every token on this line was alive at ${gridLabel(ol.from)}${sinceGrad}; each point is the share still alive at a later hour (k of n), shown with at least ${MIN_ALIVE} alive.`} /></b>
              <MiniCurve label="Share of the cohort still alive after the token's current age" height={190} xMax={ol.to - ol.from}
                points={[{ x: 0, y: 1, tip: `At ${gridLabel(ol.from)}: ${ol.aliveAtA} tokens alive` }, ...ol.forward.map((p) => ({ x: p.after, y: p.share, tip: `${later(p.after)} later (at ${gridLabel(p.hours)}): ${pct(p.share)} still alive · ${countsText(p)}` }))]}
                xTicks={[{ x: 0, label: "now" }, ...ol.horizons.map((h) => ({ x: h.after, label: `+${h.after < 48 ? `${h.after}h` : `${+(h.after / 24).toFixed(1)}d`}` }))]} />
              <span className="src">{r.cohort?.observedHours ? `${observedFor(r.cohort.observedHours)} · ` : ""}a record, not a forecast</span>
            </div>
          </div>
        )}
        {r.cohort && r.cohort.points.filter((p) => p.hours >= 1).length < 2 && <span className="src">The {cohortName} curve stops at {gridLabel(r.cohort.points.at(-1)?.hours ?? 0)}: fewer than {MIN_ALIVE} sampled tokens are alive later{r.cohort.observedHours ? ` (${observedFor(r.cohort.observedHours)})` : ""}.</span>}
        {r.cohort && r.cohort.points.filter((p) => p.hours >= 1).length >= 2 && (
          <SurvivalChart curves={[{ launchpad: r.launch.launchpadId ?? "all", pools: r.cohort.pools, everAlivePct: r.cohort.everAlivePct, points: r.cohort.points }]} height={260}
            marker={{ hours: Math.max(1, s.alive ? r.launch.ageHours : s.everAlive ? s.lifetimeHours : 1), label: `$${r.symbol} · ${s.alive ? hrs(r.launch.ageHours) : s.everAlive ? `died ${hrs(s.lifetimeHours)}` : "never alive"}` }} />
        )}
        {r.cohort && r.cohort.points.filter((p) => p.hours >= 1).length >= 2 && <span className="src">Same curve as the Survival page (Kaplan–Meier) · {cohortName} · {defLabel(def)}{r.sampleDays ? ` · launched ${r.sampleDays.first.slice(0, 10)} to ${r.sampleDays.last.slice(0, 10)}` : ""}</span>}
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Pools</h2></div>
          <table className="table" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Pool</th><th>DEX</th><th>Liquidity</th><th>24h volume</th><th>24h trades</th></tr></thead>
            <tbody>{r.pools.map((p) => (<tr key={p.address} style={{ cursor: "default" }}><td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><TokenLogo src={r.image} symbol={r.symbol} size={18} />{p.name}</span></td><td style={{ textAlign: "left" }}>{dexName(p.dex)}</td><td>{usd(p.reserve)}</td><td>{usd(p.volume24)}</td><td>{p.tx24.toLocaleString("en-US")}</td></tr>))}</tbody>
          </table>
          <span className="src">top pools · live</span>
      </section>
      <Faq title="About Token report" items={known ? faq : faq.filter((f) => !/still alive later|graduated pump.fun token|too few tokens/.test(f.q))} />
      <footer className="src">Data by CoinGecko API (on-chain token, pools, minute OHLCV, Token Info) · read live.</footer>
    </div>
  );
}
