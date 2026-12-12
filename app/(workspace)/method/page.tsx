import type { Metadata } from "next";
import { Faq } from "@/components/Faq";
import { GT_SCORE_TEXT, LOTTERY_RULE } from "@/lib/core/odds";
import { MIN_ALIVE } from "@/lib/core/best";
import { ALIVE_AT_READ_HOURS, DEAD_CHECK_SHARE, DEFINITIONS, HOURLY_RATE_SHARE, YOUNG_HOURS } from "@/lib/core/survival-rules";
import { LAUNCHPADS } from "@/lib/launchpads";
import { cached } from "@/lib/server/db";

export const metadata: Metadata = { title: "Method" };
export const revalidate = 600;

/* "At a glance" (8 December 2026): the sample's size and the latest update come from the cache the pages read */
type Survival = { computedAt: string; launches: number };

/** How every number is defined. Thresholds are read from the same code that computes them, so this page cannot drift. */
export default async function MethodPage() {
  const d = DEFINITIONS.default, s = DEFINITIONS.strict;
  const surv = await cached<Survival>("survival:strict");
  const pads = LAUNCHPADS.filter((l) => l.id !== "pumpswap").map((l) => l.name);
  const updated = surv ? new Date(surv.computedAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : "–";
  const glance: Array<[string, React.ReactNode]> = [
    ["Tokens sampled", surv ? `${surv.launches.toLocaleString("en-US")} new tokens sampled` : "–"],
    ["Since", "1 Dec 2026, daily capture"],
    ["Launchpads", pads.join(", ")],
    ["Refresh", "daily, 18:17 UTC via Vercel Cron"],
    ["Last update", updated],
    ["Sources", "CoinGecko API, SoSoValue"],
  ];
  const usd = (v: number) => `${v.toLocaleString("en-US")} USD`;
  return (
    <div className="content dz">
      <header className="page-head"><div><h1 className="page-title">Method</h1><p className="page-sub">How every number on Solana Pulse is defined and where it comes from. Open a question for the answer.</p></div></header>
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span className="kicker">At a glance</span>
        <div className="glance">
          {glance.map(([k, v]) => (<div key={k}><span>{k}</span><b>{v}</b></div>))}
        </div>
      </section>
      <Faq title="About Method" items={[
        { q: "How is the sample taken?", a: <>
        <p style={{ margin: 0 }}>Every day we take a systematic random sample of the new pools CoinGecko indexes on each launchpad: whole pages spread evenly over the day from a random start, so every new pool has the same chance, traded or not. Token traits (GT Score, holder shares, developer share) are stored when the pool is sampled, since CoinGecko shows only their current state.</p>
        <p style={{ margin: 0 }}>Small launchpads are sampled whole and pump.fun only in part, because it launches far more tokens than the others. Numbers about new tokens are therefore <b>weighted by launches</b>: each sampled pool counts for the pages CoinGecko indexed on its launchpad in its 24 h capture window, divided by the pages we sampled there (the sample reads whole pages of 20, spread evenly). A launchpad is named “best” only with at least 5 tokens behind the share, 20 observed, and no capture window carrying over half the weight. Pool counts (n) stay unweighted. New PumpSwap pools are not launches, and most are not graduated pump.fun tokens either (about a quarter are, by token mint, 7 Dec 2026): they are left out of every number and not shown as a group. Graduation is measured from the tokens we follow.</p>
        <p style={{ margin: 0 }}><b>Daily captures only.</b> Every number comes from the daily capture, which started on 1 Dec 2026, and its catch-ups for a missed day. A first-week rebuild (23–30 Nov) is stored but not used for any number: it read pools one to seven days after launch, when the index no longer lists them as it did at birth, and it shifted results in both directions. Every page shows its sample size.</p>
        </> },
        { q: "What does “alive” mean?", a: <>
        <p style={{ margin: 0 }}><b>Loose:</b> in a 24 h window at least {usd(d.minVolumeUsd)} volume, {d.minTrades} trades and {d.minBuyers} distinct buyers. <b>Strict:</b> {usd(s.minVolumeUsd)}, {s.minTrades} trades, {s.minBuyers} buyers. Strict is there to show that conclusions do not depend on the threshold.</p>
        <p style={{ margin: 0 }}>A graduated token is judged by the pool it moved to. Bonding-curve virtual liquidity never counts: aliveness is measured by trades only.</p>
        </> },
        { q: "How is the time of death measured?", a: <>
        <p style={{ margin: 0 }}>From CoinGecko minute candles (only minutes with a trade are returned). The last real trade is the last minute where the 24 h window meets the definition and the hour before it still had at least 1/{Math.round(1 / HOURLY_RATE_SHARE)} of the daily volume bar. Without that second rule, dust trades after a single burst kept tokens “alive” for up to a day. A token with a real trade in the last {ALIVE_AT_READ_HOURS} hours before we read it counts as still alive (censored).</p>
        <p style={{ margin: 0 }}>Limits: a candle says a minute had at least one trade, not how many, so we count traded minutes, a lower bound for trades; survival is slightly understated, never overstated. It also sets a measurement floor: a token needs {d.minTrades} (loose) or {s.minTrades} (strict) traded minutes to count as alive, so no death earlier than that can be seen. <b>Median lifetime</b> is the age by which half of the tokens that ever had a real market were dead (Kaplan–Meier, tokens still alive count as alive). Candles do not show buyers, so the buyer condition is checked only in the daily pool snapshots.</p>
        </> },
        { q: "How are the survival curves computed?", a: <>
        <p style={{ margin: 0 }}>Kaplan–Meier: cohorts have different ages, so a token launched yesterday counts while observed and is never counted as dead. Hourly for the first day, daily after. Every point shows how many tokens are still observed and alive. A point, a median lifetime or “alive at 24 h if alive at 1 h” is shown only with at least {MIN_ALIVE} sampled tokens still alive at that age; otherwise the page shows “–” and how many there are so far. A curve therefore ends at its last such hour and grows as the daily captures age (“observed for X days so far”). Shares carry 95% Wilson intervals.</p>
        </> },
        { q: "How are the odds measured?", a: <>
        <p style={{ margin: 0 }}>Baseline price: the volume-weighted price of minutes {LOTTERY_RULE.baselineFromMin}–{LOTTERY_RULE.baselineToMin} after launch (the first minutes belong to snipers and the launch bundle); tokens with no trade then are left out and counted. Peak: the highest price that held for two consecutive traded minutes, the first with at least {usd(LOTTERY_RULE.minMinuteUsd)} volume. A one-minute spike, for example when a pool is drained, is not a price anyone could sell at. “1 in N” is the inverse of the share, with the inverted 95% Wilson interval; “none of n” means the true odds are at best the bound shown. Prices are recorded from 2 Dec 2026.</p>
        </> },
        { q: "What is the GT Score?", a: <p style={{ margin: 0 }}>{`${GT_SCORE_TEXT} On the Odds page it is one of the launch traits, in bands (under 40, 40–70, 70 or higher); a trait that goes with survival does not cause it. Sources: CoinGecko's help article “What is the GT Score? How is the GT Score calculated?” and the CoinGecko API reference for Token Info (gt_score, gt_score_details).`}</p> },
        { q: "How are market, dominance and history measured?", a: <>
        <p style={{ margin: 0 }}><b>Meme dominance</b> = Solana memecoins&apos; market cap (CoinGecko category “Solana Meme”) ÷ SOL&apos;s market cap. <b>Stablecoin dominance</b> = USDC + USDT issued on Solana ÷ SOL&apos;s market cap. CoinGecko&apos;s “Solana Ecosystem” category is not used: it holds every token with a Solana contract, mostly multi-chain stablecoins and wrapped tokens.</p>
        <p style={{ margin: 0 }}>CoinGecko keeps no history of categories or per-chain supply, so we record both daily. Older memecoin history is <b>reconstructed</b> from the largest memecoins of the reconstruction day and understates the past (coins that died are missing); it is labelled wherever it appears. Single-day jumps of more than a quarter that revert the next day are coin-level data glitches and are replaced by the neighbours&apos; mean.</p>
        </> },
        { q: "Where do the SOL ETF numbers come from?", a: <>
        <p style={{ margin: 0 }}>Daily net flows and net assets of US spot SOL ETFs from SoSoValue. A day on which every fund reports 0 is a real day without flows (SoSoValue publishes it as zero, “Update completed”) and is drawn as a thin line on zero. A day SoSoValue has not published (no row or no value) and a value copied from the previous day are shown as <b>not published</b>, a hatched gap, never as zero. When SoSoValue&apos;s daily total is not out yet but every fund has reported, the total is the funds&apos; sum (on every day with both, they agree to the cent). Cumulative inflows are not shown, as the per-fund sums disagree with the total.</p>
        </> },
        { q: "Strict or Loose: which should I use?", a: <>
        <p style={{ margin: 0 }}><b>Strict</b> (shown first): a token is alive when its last 24 h had at least {usd(s.minVolumeUsd)} volume and {s.minTrades} traded minutes ({s.minBuyers} distinct buyers in the daily snapshots). <b>Loose</b>: {usd(d.minVolumeUsd)} and {d.minTrades} traded minutes ({d.minBuyers} buyers). Both also need the hour before to carry at least 1/{Math.round(1 / HOURLY_RATE_SHARE)} of the daily volume bar. Strict asks for a market you could actually trade in; Loose also counts small, early activity, so its shares are higher and its lifetimes longer.</p>
        <p style={{ margin: 0 }}>Use Strict for headlines and comparisons; use Loose to see how many tokens trade at all. Switch with “Survival definition” at the foot of the sidebar (behind the gear when the sidebar is collapsed); every page shows the same data under the rule you choose, and the choice is remembered.</p>
        </> },
        { q: "How are the numbers checked?", a: <>
        <p style={{ margin: 0 }}>By an independent audit (scripts/pulse/audit.ts) run before every release. It does not use the app&apos;s code: it reads the database again, computes every number with its own implementation of the rules (lifetimes from minute candles, Kaplan–Meier, weights, the lottery, the minimum-alive rule) and compares it with what the pages read, within a stated tolerance.</p>
        <p style={{ margin: 0 }}>It then opens the pages and checks that each sentence says exactly that: the numbers, the “1 in N” and “k of n”, which launchpad is named or that none is, that no share stands on fewer than {MIN_ALIVE} tokens, that the Insight of the day follows its rule, the SOL ETF days, and that news links open in a new tab with CoinGecko images only. A single mismatch fails the release.</p>
        </> },
        { q: "What changed along the way?", a: <>
        <p style={{ margin: 0 }}><b>Daily captures only</b> (4 Dec 2026): a first-week rebuild (23–30 Nov) is kept but no longer used for any number, because it was read days after launch and would see only the survivors. <b>Weighted by launches</b> (3–4 Dec): each sampled pool counts for the launches it stands for. <b>The minimum-alive rule and k of n</b> (3–4 Dec): a share, a “1 in N” or a named winner needs at least {MIN_ALIVE} tokens behind it, and every share shows k of n.</p>
        <p style={{ margin: 0 }}><b>PumpSwap is not a launchpad</b> (7 Dec): it is where pump.fun tokens trade after graduation, and most new PumpSwap pools are not graduates, so it is left out of every launch number. <b>The lottery counts only peaks before graduation</b> (7 Dec), on the pool of the entry price. <b>Catch-up windows</b> (8 Dec): a missed or late daily run is filled by a catch-up capture of exactly the hours not yet covered, so windows meet without gaps or overlaps.</p>
        </> },
        { q: "Glossary", a: <>
        <p style={{ margin: 0 }}><b>Bonding curve</b>: the launchpad&apos;s own price formula a new token trades on first; the price rises as tokens are bought. <b>Graduation</b>: the curve completes and the token moves to a regular pool (pump.fun to PumpSwap, others to Raydium or Meteora pools). <b>Real market / alive</b>: the token met the survival definition in the last 24 h (see Strict or Loose); <b>ever alive</b>: it did at least once.</p>
        <p style={{ margin: 0 }}><b>k of n</b>: k tokens out of n behind a share, so you can see how much stands behind it. <b>95% CI</b>: the range the true share most likely lies in (Wilson interval); a small n gives a wide range. <b>Weighted by launches</b>: a sampled token counts for as many launches as it stands for, so pump.fun, sampled in part, is not outweighed by small launchpads sampled whole.</p>
        </> },
        { q: "What are the limits?", a: <>
        <p style={{ margin: 0 }}>The sample covers pools CoinGecko indexes, so the very shortest-lived launches may be undercounted. Liquidity has no history, so “liquidity after graduation” is the latest read. {`Minute candles are read again while a pool is younger than ${YOUNG_HOURS} h or still alive; a dead pool only in a daily check of ${Math.round(DEAD_CHECK_SHARE * 100)}% of dead pools, so a token that comes back after dying can be counted dead (the check measures how often).`} Traits correlate with survival, they do not cause it. The Degen Index is calibrating until there are 14 days of daily data. Honeypot checks are not available on Solana.</p>
        </> },
      ]} />
      <footer className="src">Data by CoinGecko API (market, on-chain pools, minute OHLCV, Token Info, news) and SoSoValue (SOL ETF). Visual style after Coinlee; all code written from 1 Dec 2026.</footer>
    </div>
  );
}
