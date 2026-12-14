import type { Metadata } from "next";
import { cookies } from "next/headers";
import { MemeCapChart } from "@/components/MemeCapChart";
import { ReconLegend } from "@/components/ReconLegend";
import { EmbedButton } from "@/components/EmbedButton";
import { MoversTable } from "@/components/MoversTable";
import { SolPriceChart } from "@/components/SolPriceChart";
import { TokenLogo } from "@/components/TokenLogo";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { asOf, defFrom, memeMovers, overview, sampleText, siteUrl } from "@/lib/server/overview";
import { insightFor, INSIGHT_ORDER, NO_REPEAT_DAYS } from "@/lib/core/insight";
import { defLabel } from "@/lib/core/survival-rules";
import { MIN_ALIVE } from "@/lib/core/best";

export const metadata: Metadata = { title: "Market" };
export const revalidate = 300;

const usd = (v: number | null | undefined, digits = 2) => (v === null || v === undefined ? "–" : Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(digits)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${v.toFixed(2)}`);
const change = (v: number | null | undefined, unit = "%") =>
  v === null || v === undefined || !Number.isFinite(v) ? <span style={{ color: "var(--dim)" }}>–</span> : <span className={v >= 0 ? "up" : "down"}>{v >= 0 ? "▲" : "▼"} {Math.abs(v).toFixed(unit === " pts" ? 2 : 1)}{unit}</span>;

/** The market around the sample (moved from the Overview on 4 December 2026): SOL, memecoins, stablecoins,
 * meme dominance (SOL ETF left on 13 December 2026), the Degen Index parts and the movers. The Overview's market strip links here. */
export default async function MarketPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [o, movers] = await Promise.all([overview(def), memeMovers()]);
  const cohort = o.pulse?.cohort ?? null;
  const insightList = o.pulse?.insights ?? [];
  const insight = insightFor(insightList, o.insightPicks);
  const latestWindow = o.degen?.windows?.at(-1);
  /* Degen Index parts (12 December 2026, Matej): no "first value" date, the index itself comes after the hackathon. The
   * two shares are the ones the daily job already computes per capture window (degenComponents), taken from the latest
   * window that has them: its tokens were read 24 h after launch or later. */
  const STATUS_READ_MIN = 0.9;
  const lastWith = (key: "alive24hShare" | "graduationShare") => [...(o.degen?.windows ?? [])].reverse().find((w) => w[key] !== null) ?? null;
  /* "Graduated" (14 December 2026, Matej): the latest window with a status read at 24 h or older for at least 90 % of its
   * sample; with none (or a cache written before statusRead24), the latest window that has a share at all */
  const graduatedReady = [...(o.degen?.windows ?? [])].reverse().find((w) => w.graduationShare !== null && (w.statusRead24 ?? 0) >= STATUS_READ_MIN) ?? null;
  const w24 = lastWith("alive24hShare"), wGrad = graduatedReady ?? lastWith("graduationShare");
  const winDay = (w: { window: string } | null) => (w ? new Date(w.window.split("|")[1]).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "");
  /* the card's sentence, its n, the attribution and a link to the page with the data (8 December 2026) */
  const shareText = insight ? `${insight.highlight} ${insight.text}${insight.n ? ` (${insight.n})` : ""}. Data by CoinGecko API, via Solankos ${siteUrl()}/` : "";
  const howPicked = `One of ${insightList.length} facts that pass their rules today (of ${INSIGHT_ORDER.length} kinds), a different one each day and none repeated within ${NO_REPEAT_DAYS} days; the same for every visitor.`;

  return (
    <div className="content dz">
      <header className="page-head">
        <div>
          <h1 className="page-title">Market</h1>
          <p className="page-sub">SOL, Solana memecoins and stablecoins around the new-token sample.</p>
        </div>
      </header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head">
          <h2 className="section-title">Market Overview</h2><span className="live-dot">LIVE</span>
        </div>
        <div className="panel">
          {/* 14 December 2026: the seventh cell is the memecoin category's 24 h volume (the categories call already made);
           * without it the six cells span the row */}
          <div className={`grid-kpi ${o.meme?.volume_24h ? "grid-kpi-7" : "grid-kpi-6"}`}>
            <div className="kpi" id="sol"><span className="kicker">SOL price</span><span className="kpi-value" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><TokenLogo src={o.logos.sol} symbol="SOL" size={20} />{o.sol ? `$${o.sol.usd.toFixed(2)}` : "–"}</span><span className="kpi-sub">{change(o.sol?.usd_24h_change)} 24h</span></div>
            <div className="kpi"><span className="kicker">SOL market cap</span><span className="kpi-value">{usd(o.sol?.usd_market_cap)}</span><span className="kpi-sub">{change(o.sol?.usd_24h_change)} 24h</span></div>
            <div className="kpi" id="memecoins"><span className="kicker">Solana memecoins</span><span className="kpi-value">{usd(o.meme?.market_cap)}</span><span className="kpi-sub">{change(o.meme?.market_cap_change_24h)} 24h</span></div>
            {o.meme?.volume_24h ? <div className="kpi"><span className="kicker">Memecoin volume 24h</span><span className="kpi-value">{usd(o.meme.volume_24h)}</span><span className="kpi-sub">{o.meme.market_cap ? `${((o.meme.volume_24h / o.meme.market_cap) * 100).toFixed(1)}% of their market cap` : "Solana memecoins"}</span></div> : null}
            <div className="kpi">
              <span className="kicker">Meme dominance<Info text="Solana memecoins' market cap (CoinGecko category “Solana Meme”) as a share of SOL's market cap." /></span>
              <span className="kpi-value">{o.memeDom !== null ? `${o.memeDom.toFixed(1)}%` : "–"} <span style={{ fontSize: 12, color: "var(--dim)", fontWeight: 400 }}>of SOL</span></span>
              <span className="kpi-sub">{change(o.memeDom !== null && o.memeDomYesterday !== null ? o.memeDom - o.memeDomYesterday : null, " pts")} 24h</span>
            </div>
            <div className="kpi" id="stablecoins">
              <span className="kicker">Stablecoins<Info text="USDC + USDT issued on Solana (SPL supply), not their market cap on all chains." /></span>
              <span className="kpi-value" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span className="ov-logo-pair"><TokenLogo src={o.logos.usdc} symbol="USDC" size={20} /><TokenLogo src={o.logos.usdt} symbol="USDT" size={20} /></span>{usd(o.supply)}</span>
              <span className="kpi-sub">{change(o.stableChange)} 1d</span>
            </div>
            <div className="kpi">
              <span className="kicker">Sampled today<Info text={`Today's sample (every capture window of the last ~24 h, every launchpad except PumpSwap): tokens one hour old or more, and how many of them were still alive one hour after launch${cohort ? ` (${cohort.alive1hPct !== null ? `${cohort.alive1hPct.toFixed(1)}% weighted by launches` : "too few alive for a share"}; ${sampleText(cohort)})` : ""}.`} /></span>
              <span className="kpi-value">{cohort ? cohort.eligible1h.toLocaleString("en-US") : "–"}</span>
              {cohort && <span className="kpi-sub">{`tokens · ${cohort.alive1h.toLocaleString("en-US")} alive at 1 h`}</span>}
            </div>
          </div>

          <div className="split" style={{ borderTop: "1px solid var(--line)" }}>
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="section-head" style={{ justifyContent: "space-between" }}><h3 className="section-title" style={{ fontSize: 14.5 }}>Dominance vs SOL</h3><span className="kicker">of SOL market cap</span></div>
              {o.memeDom !== null && o.stableDom !== null ? (
                <>
                  {[{ label: "Meme dominance", v: o.memeDom, value: o.meme?.market_cap, color: "var(--acc)", tip: "Solana memecoins' market cap as a share of SOL's market cap. Bars on a 0–100% scale of SOL's market cap." }, { label: "Stablecoin dominance", v: o.stableDom, value: o.supply, color: "var(--spark)", tip: "USDC + USDT on Solana as a share of SOL's market cap. Bars on a 0–100% scale of SOL's market cap." }].map((r) => (
                    <div key={r.label} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{r.label}<Info text={r.tip} /></span><b>{r.v.toFixed(1)}% <span style={{ color: "var(--dim)", fontWeight: 400 }}>{usd(r.value)}</span></b></div>
                      <div style={{ height: 8, borderRadius: 4, background: "var(--chip)" }}><div style={{ width: `${Math.min(100, r.v)}%`, height: "100%", borderRadius: 4, background: r.color }} /></div>
                    </div>
                  ))}
                </>
              ) : <p className="section-note">Market data unavailable right now.</p>}
            </div>

            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="section-head" style={{ justifyContent: "space-between" }}><h3 className="section-title" style={{ fontSize: 14.5 }}>Solana Degen Index</h3></div>
              {latestWindow && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 12px", fontSize: 13 }}>
                  <span style={{ color: "var(--text2)", display: "inline-flex", alignItems: "center", gap: 6 }}>Launches indexed, latest capture<Info text="New launches CoinGecko indexed in our latest daily capture window (pages × 20, PumpSwap left out): the input of the Degen Index. The average over all daily captures is on Highlights (Daily memecoin launches) and in the League table." /></span><b>{latestWindow.launches.toLocaleString("en-US")}</b>
                  <span style={{ color: "var(--text2)", display: "inline-flex", alignItems: "center", gap: 6 }}>Alive at 24 h ({defLabel(def)})<Info text={w24 ? `Share of the tokens sampled in the capture window of ${winDay(w24)} (the latest with tokens read 24 h after launch or later and at least ${MIN_ALIVE} alive then) still alive 24 h after launch, ${defLabel(def)} definition, weighted by launches; the same lifetime rule as on Survival.` : "No capture window has tokens read 24 h after launch yet."} /></span><b>{w24 ? `${(w24.alive24hShare! * 100).toFixed(1)}%` : "–"}</b>
                  <span style={{ color: "var(--text2)", display: "inline-flex", alignItems: "center", gap: 6 }}>Graduated<Info text={wGrad ? `Share of the tokens sampled in the capture window of ${winDay(wGrad)} that had graduated, by their status read 24 h after launch or later, weighted by launches.` : "No capture window has a graduation status read 24 h after launch yet."} /></span><b>{wGrad ? `${(wGrad.graduationShare! * 100).toFixed(1)}% of sampled` : "–"}</b>
                </div>
              )}
            </div>

            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12, boxShadow: "inset 0 2px 0 0 var(--acc)" }}>
              <div className="section-head" style={{ justifyContent: "space-between" }}><h3 className="section-title" style={{ fontSize: 14.5 }}>Insight of the day</h3><span className="kicker">{new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span></div>
              {insight ? (
                <>
                  <p style={{ margin: 0, fontSize: 19, lineHeight: 1.35, fontWeight: 600 }}>
                    <span style={{ background: "var(--sol-gradient)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{insight.highlight}</span> {insight.text}.<Info text={`${insight.note}${/[.)]$/.test(insight.note) ? "" : "."} ${howPicked}`} />
                  </p>
                  <div style={{ display: "flex", gap: 8 }}>
                    <a className="btn btn-sol" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener">Share on X</a>
                    <a className="btn" href={insight.link}>See the data →</a>
                  </div>
                </>
              ) : <p className="section-note">No computed insight yet.</p>}
            </div>
          </div>

          <div className="panel-pad" style={{ borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }}>
            <SolPriceChart initial={o.solPoints} head={<>
              <h3 className="section-title" style={{ fontSize: 14.5 }}>SOL Price</h3>
              <span className="kicker">Mkt cap <b style={{ color: "var(--text)" }}>{usd(o.sol?.usd_market_cap)}</b> · 24h {change(o.sol?.usd_24h_change)}</span>
              <EmbedButton path="/embed/sol-price" title="SOL price" site={siteUrl()} />
            </>} />
          </div>

          <div className="panel-pad" style={{ borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }}>
            <MemeCapChart points={o.memeSeries} head={<>
              <h3 className="section-title" style={{ fontSize: 14.5 }}>Solana Memecoins Market Cap</h3>
              <span className="kicker">Now <b style={{ color: "var(--text)" }}>{usd(o.meme?.market_cap)}</b> · 24h {change(o.meme?.market_cap_change_24h)} · dominance <b style={{ color: "var(--text)" }}>{o.memeDom?.toFixed(1) ?? "–"}%</b></span>
              <EmbedButton path="/embed/memecoins" title="Solana memecoins market cap" site={siteUrl()} />
            </>} />
            <ReconLegend measuredFrom={o.measuredFrom} top={o.recon?.top ?? 50} />
          </div>
        </div>
      </section>

      <MoversTable movers={movers} asOf={asOf(movers)} />
      <Faq title="About Market" items={[
        { q: "What is meme dominance?", a: <p>The market cap of CoinGecko&apos;s “Solana Meme” category divided by SOL&apos;s market cap. Stablecoin dominance is USDC + USDT issued on Solana divided by SOL&apos;s market cap.</p> },
        { q: "Why is part of the memecoin chart dashed?", a: <p>{o.recon ? `Before our daily record started, the history is rebuilt from today's top ${o.recon.top} memecoins (${o.recon.date}; they were ${o.recon.coveragePct}% of the category that day), so it understates the past. From ${o.measuredFrom ?? "the first daily record"} the line is the category's own daily value.` : "Before our daily record started, the history is rebuilt from today's largest memecoins and understates the past."}</p> },
        { q: "What is the Degen Index?", a: <p>A planned daily score of launch activity and survival. The combined score is not published yet; the card shows its parts: launches indexed in the latest capture, the share alive at 24 h and the share that graduated, each from the latest capture window that has it.</p> },
        { q: "What is “sampled today”?", a: <p>{cohort ? `Our random sample of new launches over every capture window of the last ~24 h (every launchpad except PumpSwap): ${sampleText(cohort)}, counting tokens at least an hour old. The share alive at 1 h is weighted by launches per launchpad.` : "Our latest daily random sample of new launches; none yet."}</p> },
        { q: "Where does the data come from?", a: <p>Market data from the CoinGecko API (prices, categories, on-chain supply), and survival figures from our own daily sample.</p> },
      ]} />
    </div>
  );
}
