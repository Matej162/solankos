import { LaunchpadLabel } from "@/components/LaunchpadMark";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { CheckToken } from "@/components/CheckToken";
import { CopyButton } from "@/components/CopyButton";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { MiniCurve } from "@/components/MiniCurve";
import { TokenLogo } from "@/components/TokenLogo";
import { Faq } from "@/components/Faq";
import { SurvivalChart } from "@/components/SurvivalChart";
import { Info } from "@/components/Tooltip";
import { query } from "@/lib/server/db";
import { MIN_ALIVE, observedFor } from "@/lib/core/best";
import { countsText, gridLabel } from "@/lib/core/outlook";
import { defFrom } from "@/lib/server/overview";
import { allowReport, mintFromCoin, tokenReport } from "@/lib/server/token";
import { launchpadName } from "@/lib/launchpads";

export const metadata: Metadata = { title: "Token report" };
export const dynamic = "force-dynamic";

const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(3)}`);

/* "6 h later", "2 days later" */
const later = (h: number) => (h < 48 ? `${h} h` : `${+(h / 24).toFixed(1)} days`);

async function Search({ message }: { message?: string }) {
  /* Real tokens from today's sample, as starting points: new launches only (no PumpSwap), each token and each name once */
  const rows = await query<{ token_address: string; name: string; launchpad: string; token_image: string | null }>(
    "SELECT token_address, name, launchpad, token_image FROM pools WHERE capture_kind IN ('daily', 'catchup') AND launchpad != 'pumpswap' ORDER BY created_at DESC LIMIT 60"
  ).catch(() => []);
  const seen = new Set<string>();
  const recent = rows.filter((r) => {
    const symbol = r.name.split(" / ")[0].trim().toUpperCase();
    if (seen.has(r.token_address) || seen.has(symbol)) return false;
    seen.add(r.token_address); seen.add(symbol);
    return true;
  }).slice(0, 8);
  return (
    <div className="content dz">
      <header className="page-head"><div><h1 className="page-title">Token report</h1><p className="page-sub">Paste any Solana token address: we measure it live by the same rules as the survival curves and place it on its launchpad&apos;s curve.</p></div></header>
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <CheckToken large />
        {message && <p className="err" role="alert" style={{ margin: 0 }}>{message}</p>}
        {recent.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <span className="kicker">From today&apos;s sample</span>
            {recent.map((r) => (<Link key={r.token_address} href={`/token?address=${r.token_address}`} className="btn" style={{ height: 28, fontSize: 12 }}><TokenLogo src={r.token_image} symbol={r.name} size={16} />{r.name.split(" / ")[0]} <span style={{ color: "var(--dim)" }}><LaunchpadLabel id={r.launchpad} size={12} /></span></Link>))}
          </div>
        )}
      </section>
      <p className="kpi-sub">Each report costs a few CoinGecko calls and is cached for 5 minutes. Data by CoinGecko API.</p>
    </div>
  );
}

export default async function TokenPage({ searchParams }: { searchParams: Promise<{ address?: string; coin?: string }> }) {
  const sp = await searchParams;
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  let address = sp.address?.trim();
  if (!address && sp.coin) {
    address = (await mintFromCoin(sp.coin)) ?? undefined;
    if (!address) return <Search message="This coin has no Solana token address on CoinGecko." />;
  }
  if (!address) return <Search />;
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowReport(ip)) return <Search message="Too many reports from this address in 10 minutes. Try again shortly." />;
  const r = await tokenReport(address, def);
  if ("error" in r) return <Search message={r.error} />;

  const lp = r.launch.launchpadId ? launchpadName(r.launch.launchpadId) : null;
  const cohortName = lp ? `${lp} tokens` : "tokens of this launchpad";
  const s = r.status;
  /* the outlook (alive tokens only): S(A + h) / S(A) on the cohort's curve, A = the grid hour at its age */
  const ol = r.outlook;
  const sinceGrad = r.graduated ? " since graduation" : "";
  const atA = (a: number) => (a === 0 ? `Of ${cohortName} that had a real market` : `Of ${cohortName} still alive at ${gridLabel(a)}${sinceGrad}`);
  const ageNote = ol ? (Math.abs(r.launch.ageHours - ol.from) > 0.05 ? ` (this token: ${hrs(r.launch.ageHours)}${sinceGrad}; the curve is read on whole hours)` : "") : "";
  const headline = !s.everAlive
    ? { big: "Never alive", text: `This token never had a real market by the ${def} definition${r.cohort ? `, like ${(100 - r.cohort.everAlivePct).toFixed(0)}% of sampled ${cohortName}` : ""}.` }
    : s.alive
      ? (ol?.kind === "ok"
        ? { big: pct(ol.head.share), text: `${atA(ol.from)}${ageNote}, ${pct(ol.head.share)} were still alive ${later(ol.to - ol.from)} later (${countsText(ol.head)}).` }
        : ol?.kind === "tooFew"
          ? { big: "–", text: `${atA(ol.from)}${ageNote}: too few tokens observed this long yet (${ol.k} alive at ${gridLabel(ol.at)}${sinceGrad} so far).` }
          : { big: "Alive", text: lp ? `No ${cohortName} curve to compare with yet.` : `It still trades at ${hrs(r.launch.ageHours)}. We don't sample this launchpad yet, so there is no cohort to compare with.` })
      : { big: `Died at ${hrs(s.lifetimeHours)}`, text: `Its last real trade came ${hrs(s.lifetimeHours)} after ${r.graduated ? "graduation" : "launch"}${r.cohort?.atDeath ? `; ${pct(r.cohort.atDeath.share)} of ${cohortName} were still alive at that age` : ""}.` };
  const share = `${r.symbol}: ${headline.big} ${headline.text} (${def} definition). Data by CoinGecko API, via Solana Pulse`;

  const faq = [
    { q: "How is “X% were still alive later” worked out?", a: <p>{`From our daily sample of the same launchpad: of the sampled tokens alive at this token's age (whole hours${sinceGrad}) that were read long enough after creation to reach the later age, the share that was still alive then: k of n, with a 95% Wilson interval on the same counts. One launchpad, so no weights. A later age is shown only with at least ${MIN_ALIVE} tokens alive.`}</p> },
    { q: "Is this a forecast?", a: <p>No. It is a record of what happened to tokens like this one in our sample, with no adjustment for this token&apos;s own holders, developer or traits.</p> },
    { q: "Why is there no cohort for a graduated pump.fun token?", a: <p>When a pump.fun token graduates it moves to a PumpSwap pool, and its age here counts from that pool&apos;s creation. Most new PumpSwap pools in our sample are not graduated pump.fun tokens, so they are no cohort of graduates. We don&apos;t have a reliable cohort for graduated tokens yet, so the report shows no comparison or outlook for them.</p> },
    { q: "Why does it say “too few tokens observed this long yet”?", a: <p>{`A share needs at least ${MIN_ALIVE} sampled tokens alive at that age. The daily capture started on 1 Dec 2026, so older ages fill in as the sample ages${r.cohort?.observedHours ? ` (${observedFor(r.cohort.observedHours)})` : ""}.`}</p> },
    { q: "How is this token's own status measured?", a: <p>{`Live, from minute candles of its launch pool${r.pools.length > 1 ? " and its most liquid pool" : ""}, by the same rule as the curves. Buyers are not visible in candles, so the buyer condition is not checked here.`}</p> },
    { q: "How fresh is the report?", a: <p>Each report costs a few CoinGecko calls and is cached for 5 minutes.</p> },
    { q: "Where does the data come from?", a: <p>The token, its pools and its minute candles come from the CoinGecko on-chain API, live and cached for a few minutes. The comparison curve comes from our daily random sample of new tokens of the same launchpad.</p> },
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
          <DefinitionBadge value={def} />
        </div>
      </header>

      <div className="panel">
        <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
          {r.graduated ? (
            <div className="kpi"><span className="kicker">Launch · graduated</span><span className="kpi-value" style={{ fontSize: 17 }}>pump.fun → PumpSwap</span><span className="kpi-sub">graduated {new Date(r.launch.createdAt * 1000).toUTCString().slice(5, 22)} UTC{r.graduated.launchedAt ? ` · launched ${new Date(r.graduated.launchedAt * 1000).toUTCString().slice(5, 22)} UTC` : ""}</span></div>
          ) : (
            <div className="kpi"><span className="kicker">Launch</span><span className="kpi-value" style={{ fontSize: 17 }}>{lp ?? r.launch.dex}</span><span className="kpi-sub">{new Date(r.launch.createdAt * 1000).toUTCString().slice(5, 22)} UTC{!lp ? " · not a sampled launchpad" : ""}</span></div>
          )}
          <div className="kpi"><span className="kicker">{r.graduated ? "Age since graduation" : "Age"}{r.graduated && <Info text="Its age counts from the PumpSwap pool's creation, not from the pump.fun launch. We don't have a reliable cohort for graduated tokens yet." />}</span><span className="kpi-value">{hrs(r.launch.ageHours)}</span><span className="kpi-sub">{s.tradedMinutes.toLocaleString("en-US")} traded minutes{s.complete ? "" : " (recent part only)"}</span></div>
          <div className="kpi"><span className="kicker">Status · {def}<Info text="Alive: a real trade (definition met in 24 h, still trading at its hourly pace) within the last 6 hours." /></span><span className={`kpi-value ${s.alive ? "up" : "down"}`}>{s.alive ? "Alive" : s.everAlive ? "Dead" : "Never alive"}</span><span className="kpi-sub">{s.alive ? "real trading in the last 6 h" : s.everAlive ? `last real trade at ${hrs(s.lifetimeHours)}` : "no 24 h window met the definition"}</span></div>
          <div className="kpi"><span className="kicker">Cohort alive at this age</span><span className="kpi-value">{r.cohort?.atAge ? pct(r.cohort.atAge.share) : "–"}</span><span className="kpi-sub">{r.cohort?.atAge?.n !== undefined ? `${r.cohort.atAge.k} of ${r.cohort.atAge.n} ${cohortName} read this long after ${r.graduated ? "graduation" : "launch"}` : r.cohort ? `${cohortName}, sample n=${r.cohort.pools.toLocaleString("en-US")}` : r.graduated ? "no reliable cohort for graduated tokens yet" : "launchpad not sampled"}</span></div>
          <div className="kpi"><span className="kicker">Peak since minutes 5–15<Info text="Highest price that held for two traded minutes, against the volume-weighted price of minutes 5–15 (the Odds rule)." /></span><span className="kpi-value">{r.multiple ? `${r.multiple.toFixed(1)}×` : "–"}</span><span className="kpi-sub">{r.multiple ? "from the minute 5–15 price" : s.complete ? "no trade in minutes 5–15" : "history too long to read here"}</span></div>
          <div className="kpi"><span className="kicker">Price · FDV</span><span className="kpi-value" style={{ fontSize: 17 }}>{usd(r.priceUsd)}</span><span className="kpi-sub">FDV {usd(r.fdvUsd)}</span></div>
        </div>
      </div>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10, boxShadow: "inset 0 2px 0 0 var(--acc)" }}>
        <p style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em" }}>
          <span style={{ background: "var(--sol-gradient)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{headline.big}</span>
          {s.alive && ol?.kind === "ok" && <span className="mono" style={{ fontSize: 14, fontWeight: 500, color: "var(--text2)", letterSpacing: 0, marginLeft: 12 }}>{countsText(ol.head)}</span>}
        </p>
        <p className="section-note" style={{ margin: 0, fontSize: 15 }}>{headline.text}</p>
        {r.graduated ? <span className="kpi-sub">We don&apos;t have a reliable cohort for graduated tokens yet.</span> : !lp && (s.everAlive && !s.alive || !s.everAlive) && <span className="kpi-sub">We don&apos;t sample this launchpad yet, so there is no cohort to compare with.</span>}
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
        {r.cohort && r.cohort.points.filter((p) => p.hours >= 1).length >= 2 && <span className="src">Same curve as the Survival page (Kaplan–Meier) · {cohortName} · {def}{r.sampleDays ? ` · launched ${r.sampleDays.first.slice(0, 10)} to ${r.sampleDays.last.slice(0, 10)}` : ""}</span>}
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Pools</h2></div>
          <table className="table" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Pool</th><th>DEX</th><th>Liquidity</th><th>24h volume</th><th>24h trades</th></tr></thead>
            <tbody>{r.pools.map((p) => (<tr key={p.address} style={{ cursor: "default" }}><td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><TokenLogo src={r.image} symbol={r.symbol} size={18} />{p.name}</span></td><td style={{ textAlign: "left" }}>{p.dex}</td><td>{usd(p.reserve)}</td><td>{usd(p.volume24)}</td><td>{p.tx24.toLocaleString("en-US")}</td></tr>))}</tbody>
          </table>
          <span className="src">top pools · live</span>
      </section>
      <Faq title="About Token report" items={faq} />
      <footer className="src">Data by CoinGecko API (on-chain token, pools, minute OHLCV, Token Info) · live, cached 5 minutes.</footer>
    </div>
  );
}
