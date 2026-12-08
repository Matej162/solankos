import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AreaChart } from "@/components/AreaChart";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { EmbedButton } from "@/components/EmbedButton";
import { MoversTable } from "@/components/MoversTable";
import { SolPriceChart } from "@/components/SolPriceChart";
import { TokenLogo } from "@/components/TokenLogo";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { tooFew } from "@/lib/core/best";
import { asOf, defFrom, insightOfDay, marketSentence, memeMovers, memeSentence, overview, solSentence, windowText } from "@/lib/server/overview";

export const metadata: Metadata = { title: "Market" };
export const revalidate = 300;

const usd = (v: number | null | undefined, digits = 2) => (v === null || v === undefined ? "–" : Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(digits)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${v.toFixed(2)}`);
const change = (v: number | null | undefined, unit = "%") =>
  v === null || v === undefined || !Number.isFinite(v) ? <span style={{ color: "var(--dim)" }}>–</span> : <span className={v >= 0 ? "up" : "down"}>{v >= 0 ? "▲" : "▼"} {Math.abs(v).toFixed(unit === " pts" ? 2 : 1)}{unit}</span>;
const weekAgo = (points: Array<{ t: number; v: number }>) => {
  if (points.length < 8) return null;
  const last = points.at(-1)!;
  const before = [...points].reverse().find((p) => p.t <= last.t - 7 * 86_400_000);
  return before ? ((last.v - before.v) / before.v) * 100 : null;
};

/** The market around the sample (moved from the Overview on 4 December 2026): SOL, memecoins, stablecoins, ETF flows,
 * meme dominance, the Degen Index parts and the movers. The Overview's market strip links here. */
export default async function MarketPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [o, movers] = await Promise.all([overview(def), memeMovers()]);
  const sentence = marketSentence(o);
  const cohort = o.pulse?.cohort ?? null;
  const insightList = o.pulse?.insights ?? [];
  const insight = insightOfDay(insightList);
  const degenDays = o.degen?.dailyDays ?? 0;
  const minDays = o.degen?.minDays ?? 14;
  const firstDaily = o.degen?.windows?.[0]?.window.split("|")[1];
  const indexFrom = firstDaily ? new Date(Date.parse(firstDaily) + (minDays - 1) * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : null;
  const latestWindow = o.degen?.windows?.at(-1);
  const solW = weekAgo(o.solPoints);
  const shareText = insight ? `${insight.highlight} ${insight.text} (${insight.note}). Data by CoinGecko API, via Solana Pulse` : "";

  return (
    <div className="content dz">
      <header className="page-head">
        <div>
          <h1 className="page-title">Market</h1>
          <p className="page-sub">SOL, Solana memecoins, stablecoins and ETF flows around the new-token sample.</p>
        </div>
        <DefinitionBadge value={def} />
      </header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head">
          <h2 className="section-title">Market Overview</h2><span className="live-dot">LIVE</span>
          {sentence && <span className="section-note">{sentence}</span>}
        </div>
        <div className="panel">
          <div className="grid-kpi">
            <div className="kpi" id="sol"><span className="kicker">SOL price</span><span className="kpi-value" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><TokenLogo src={o.logos.sol} symbol="SOL" size={20} />{o.sol ? `$${o.sol.usd.toFixed(2)}` : "–"}</span><span className="kpi-sub">{change(o.sol?.usd_24h_change)} 24h{solW !== null && <> · {change(solW)} w/w</>}</span></div>
            <div className="kpi"><span className="kicker">SOL market cap</span><span className="kpi-value">{usd(o.sol?.usd_market_cap)}</span><span className="kpi-sub">{change(o.sol?.usd_24h_change)} 24h</span></div>
            <div className="kpi" id="memecoins"><span className="kicker">Solana memecoins</span><span className="kpi-value">{usd(o.meme?.market_cap)}</span><span className="kpi-sub">{change(o.meme?.market_cap_change_24h)} 24h</span></div>
            <div className="kpi">
              <span className="kicker">Meme dominance<Info text="Solana memecoins' market cap (CoinGecko category “Solana Meme”) divided by SOL's market cap." /></span>
              <span className="kpi-value">{o.memeDom !== null ? `${o.memeDom.toFixed(1)}%` : "–"} <span style={{ fontSize: 12, color: "var(--dim)", fontWeight: 400 }}>of SOL</span></span>
              <span className="kpi-sub">{change(o.memeDom !== null && o.memeDomYesterday !== null ? o.memeDom - o.memeDomYesterday : null, " pts")} 24h</span>
            </div>
            <div className="kpi" id="stablecoins">
              <span className="kicker">Stablecoins<Info text="USDC + USDT issued on Solana (SPL supply), not their market cap on all chains." /></span>
              <span className="kpi-value" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span className="ov-logo-pair"><TokenLogo src={o.logos.usdc} symbol="USDC" size={20} /><TokenLogo src={o.logos.usdt} symbol="USDT" size={20} /></span>{usd(o.supply)}</span>
              <span className="kpi-sub">{o.stableChange !== null ? <>{change(o.stableChange)} since last daily record</> : `daily record from ${o.measuredFrom ?? "–"}`}</span>
            </div>
            <div className="kpi">
              <span className="kicker">SOL ETF net flow</span>
              <span className={`kpi-value ${o.etfLatest && o.etfLatest.total.flow.value! >= 0 ? "up" : "down"}`}>{o.etfLatest ? `${o.etfLatest.total.flow.value! >= 0 ? "+" : "−"}${usd(Math.abs(o.etfLatest.total.flow.value!))}` : "–"}</span>
              <span className="kpi-sub">{o.etfLatest ? new Date(o.etfLatest.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "no published day"}</span>
            </div>
            <div className="kpi">
              <span className="kicker">Sampled today<Info text="Our latest daily random sample of new launches (every launchpad except PumpSwap, whose pools are graduated tokens): sampled tokens one hour old or more, and how many were still alive one hour after launch. The share is weighted by launches indexed per launchpad." /></span>
              <span className="kpi-value">{cohort ? `${cohort.eligible1h} / ${cohort.alive1h}` : "–"} <span style={{ fontSize: 12, color: "var(--dim)", fontWeight: 400 }}>{def}</span></span>
              <span className="kpi-sub">{cohort && cohort.eligible1h ? (cohort.alive1hPct !== null ? `${cohort.alive1hPct.toFixed(1)}% alive at 1h · sample n=${cohort.eligible1h}` : `share not shown: ${tooFew(cohort.alive1h)}`) : "no daily sample yet"}</span>
            </div>
            <div className="kpi" style={{ background: "var(--acc-tint)" }}>
              <span className="kicker" style={{ display: "flex", justifyContent: "space-between", gap: 4, whiteSpace: "nowrap" }}>Degen index <span className="badge badge-warn" style={{ padding: "1px 4px", letterSpacing: "0.02em" }}>Calibrating</span></span>
              <span className="kpi-value" style={{ fontSize: 15 }}>{degenDays} of {minDays} days</span>
              <div style={{ height: 6, borderRadius: 3, background: "var(--chip)", overflow: "hidden" }}><div style={{ width: `${Math.min(100, (degenDays / minDays) * 100)}%`, height: "100%", background: "var(--sol-gradient)" }} /></div>
              <span className="kpi-sub">{indexFrom ? `index from ${indexFrom}` : "needs daily data"}</span>
            </div>
          </div>

          <div className="split" style={{ borderTop: "1px solid var(--line)" }}>
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="section-head" style={{ justifyContent: "space-between" }}><h3 className="section-title" style={{ fontSize: 14.5 }}>Dominance vs SOL</h3><span className="kicker">of SOL market cap</span></div>
              {o.memeDom !== null && o.stableDom !== null ? (
                <>
                  <p className="section-note" style={{ margin: 0 }}>Stablecoins on Solana are worth {(o.stableDom / o.memeDom).toFixed(1)}× all Solana memecoins combined.</p>
                  {[{ label: "Meme dominance", v: o.memeDom, value: o.meme?.market_cap, color: "var(--acc)", tip: "Solana memecoins ÷ SOL market cap" }, { label: "Stablecoin dominance", v: o.stableDom, value: o.supply, color: "var(--spark)", tip: "USDC + USDT on Solana ÷ SOL market cap" }].map((r) => (
                    <div key={r.label} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{r.label}<Info text={r.tip} /></span><b>{r.v.toFixed(1)}% <span style={{ color: "var(--dim)", fontWeight: 400 }}>{usd(r.value)}</span></b></div>
                      <div style={{ height: 8, borderRadius: 4, background: "var(--chip)" }}><div style={{ width: `${Math.min(100, r.v)}%`, height: "100%", borderRadius: 4, background: r.color }} /></div>
                    </div>
                  ))}
                  <span className="kpi-sub">Bars on a 0–100% scale of SOL&apos;s market cap.</span>
                </>
              ) : <p className="section-note">Market data unavailable right now.</p>}
            </div>

            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="section-head" style={{ justifyContent: "space-between" }}><h3 className="section-title" style={{ fontSize: 14.5 }}>Solana Degen Index</h3><span className="badge badge-warn">Calibrating</span></div>
              <p className="section-note" style={{ margin: 0 }}>{`The index needs ${minDays} days of daily data; we have ${degenDays}, so these are its parts.`}</p>
              {latestWindow && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 12px", fontSize: 13 }}>
                  <span style={{ color: "var(--text2)" }}>Launches indexed per day (estimate)</span><b>{latestWindow.launches.toLocaleString("en-US")}</b>
                  <span style={{ color: "var(--text2)" }}>Alive at 24 h ({def}, sample)</span><b>{latestWindow.alive24hShare !== null ? `${(latestWindow.alive24hShare * 100).toFixed(1)}%` : "–"}</b>
                  <span style={{ color: "var(--text2)" }}>Graduated</span><b>{latestWindow.graduationShare !== null ? `${(latestWindow.graduationShare * 100).toFixed(1)}%` : "pending"}</b>
                  <span className="src" style={{ gridColumn: "1 / -1" }}>capture of {latestWindow.window.split("|")[1]} · n={latestWindow.sampled} launches</span>
                </div>
              )}
            </div>

            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12, boxShadow: "inset 0 2px 0 0 var(--acc)" }}>
              <div className="section-head" style={{ justifyContent: "space-between" }}><h3 className="section-title" style={{ fontSize: 14.5 }}>Insight of the day</h3><span className="kicker">{new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span></div>
              {insight ? (
                <>
                  <p style={{ margin: 0, fontSize: 19, lineHeight: 1.35, fontWeight: 600 }}>
                    <span style={{ background: "var(--sol-gradient)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{insight.highlight}</span> {insight.text} <span style={{ color: "var(--dim)", fontWeight: 400, fontSize: 15 }}>({insight.note})</span>
                  </p>
                  <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                    <a className="btn btn-sol" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener">Share on X</a>
                    <a className="btn" href={insight.link}>See the data →</a>
                  </div>
                </>
              ) : <p className="section-note">No computed insight yet.</p>}
            </div>
          </div>

          <div className="panel-pad" style={{ borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div className="section-head"><h3 className="section-title" style={{ fontSize: 14.5 }}>SOL Price</h3><span className="kicker">Mkt cap <b style={{ color: "var(--text)" }}>{usd(o.sol?.usd_market_cap)}</b> · 24h <b style={{ color: "var(--text)" }}>{o.sol ? `${o.sol.usd_24h_change.toFixed(1)}%` : "–"}</b></span></div>
              <EmbedButton path="/embed/sol-price" title="SOL price" />
            </div>
            {solSentence(o.solPoints) && <p className="section-note" style={{ margin: 0 }}>{solSentence(o.solPoints)}</p>}
            <SolPriceChart initial={o.solPoints} />
          </div>

          <div className="panel-pad" style={{ borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div className="section-head">
                <h3 className="section-title" style={{ fontSize: 14.5 }}>Solana Memecoins Market Cap</h3>
                <span className="kicker">Now <b style={{ color: "var(--text)" }}>{usd(o.meme?.market_cap)}</b> · dominance <b style={{ color: "var(--text)" }}>{o.memeDom?.toFixed(1) ?? "–"}%</b></span>
                <span className="badge badge-warn">Reconstructed history</span>
              </div>
              <EmbedButton path="/embed/memecoins" title="Solana memecoins market cap" />
            </div>
            {memeSentence(o.memeSeries) && <p className="section-note" style={{ margin: 0 }}>{memeSentence(o.memeSeries)}</p>}
            <AreaChart points={o.memeSeries} label="Solana memecoins market cap" />
            <span className="src">dashed: reconstructed · solid: measured daily{o.measuredFrom ? ` from ${o.measuredFrom}` : ""}</span>
          </div>
        </div>
      </section>

      <MoversTable movers={movers} asOf={asOf(movers)} />
      <Faq title="About Market" items={[
        { q: "What is meme dominance?", a: <p>The market cap of CoinGecko&apos;s “Solana Meme” category divided by SOL&apos;s market cap. Stablecoin dominance is USDC + USDT issued on Solana divided by SOL&apos;s market cap.</p> },
        { q: "Why is part of the memecoin chart dashed?", a: <p>{o.recon ? `Before our daily record started, the history is rebuilt from today's top ${o.recon.top} memecoins (${o.recon.date}; they were ${o.recon.coveragePct}% of the category that day), so it understates the past. From ${o.measuredFrom ?? "the first daily record"} the line is the category's own daily value.` : "Before our daily record started, the history is rebuilt from today's largest memecoins and understates the past."}</p> },
        { q: "What is the Degen Index?", a: <p>{`A daily score of launch activity, first-hour buying and survival, each ranked against the last 30 days. It needs ${minDays} days of daily data and we have ${degenDays}${indexFrom ? `; the first value appears on ${indexFrom}` : ""}. Until then the page shows its parts.`}</p> },
        { q: "What is “sampled today”?", a: <p>{cohort ? `Our latest random sample of new launches (every launchpad except PumpSwap): ${cohort.eligible1h} tokens at least an hour old, of about ${Math.round(cohort.launchesPerDay).toLocaleString("en-US")} launches indexed in the ${windowText(cohort.windowHours)} before the capture of ${cohort.window.split("|")[1]}. The share alive at 1 h is weighted by launches per launchpad.` : "Our latest daily random sample of new launches; none yet."}</p> },
        { q: "Where does the data come from?", a: <p>Market data from the CoinGecko API (prices, categories, on-chain supply), SOL ETF flows from SoSoValue, and survival figures from our own daily sample.</p> },
      ]} />
      <footer className="src">Data by CoinGecko API (market, on-chain) · SoSoValue (SOL ETF) · Pulse figures from our daily sample.</footer>
    </div>
  );
}
