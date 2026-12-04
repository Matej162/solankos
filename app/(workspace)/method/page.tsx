import type { Metadata } from "next";
import { LOTTERY_RULE } from "@/lib/core/odds";
import { MIN_ALIVE } from "@/lib/core/best";
import { ALIVE_AT_READ_HOURS, DEFINITIONS, HOURLY_RATE_SHARE } from "@/lib/core/survival-rules";

export const metadata: Metadata = { title: "Method" };

function Item({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}><h2 className="section-title">{title}</h2><div className="section-note" style={{ display: "flex", flexDirection: "column", gap: 8 }}>{children}</div></section>
  );
}

/** How every number is defined. Thresholds are read from the same code that computes them, so this page cannot drift. */
export default function MethodPage() {
  const d = DEFINITIONS.default, s = DEFINITIONS.strict;
  const usd = (v: number) => `${v.toLocaleString("en-US")} USD`;
  return (
    <div className="content">
      <header className="page-head"><div><h1 className="page-title">Method</h1><p className="page-sub">How every number on Solana Pulse is defined and where it comes from.</p></div></header>
      <Item title="The sample">
        <p style={{ margin: 0 }}>Every day we take a systematic random sample of the new pools CoinGecko indexes on each launchpad: whole pages spread evenly over the day from a random start, so every new pool has the same chance, traded or not. Token traits (GT Score, holder shares, developer share) are stored when the pool is sampled, since CoinGecko shows only their current state.</p>
        <p style={{ margin: 0 }}>The sample takes about the same number of pools from every launchpad, but pump.fun launches far more tokens than the others. Numbers about new tokens are therefore <b>weighted by launches</b>: each sampled pool counts for the pages CoinGecko indexed on its launchpad in its 24 h capture window, divided by the pages we sampled there (the sample reads whole pages of 20, spread evenly). A launchpad is named “best” only with at least 5 tokens behind the share, 20 observed, and no capture window carrying over half the weight. Pool counts (n) stay unweighted. PumpSwap pools are graduated pump.fun tokens, not launches: they are left out of every launch number and shown only after graduation.</p>
        <p style={{ margin: 0 }}><b>Daily captures only.</b> Every number comes from the daily capture, which started on 1 Dec 2026, and its catch-ups for a missed day. A first-week rebuild (23–30 Nov) is stored but not used for any number: it read pools one to seven days after launch, when the index no longer lists them as it did at birth, and it shifted results in both directions. Every page shows its sample size.</p>
      </Item>
      <Item title="Alive">
        <p style={{ margin: 0 }}><b>Default:</b> in a 24 h window at least {usd(d.minVolumeUsd)} volume, {d.minTrades} trades and {d.minBuyers} distinct buyers. <b>Strict:</b> {usd(s.minVolumeUsd)}, {s.minTrades} trades, {s.minBuyers} buyers. Strict is there to show that conclusions do not depend on the threshold.</p>
        <p style={{ margin: 0 }}>A graduated token is judged by the pool it moved to. Bonding-curve virtual liquidity never counts: aliveness is measured by trades only.</p>
      </Item>
      <Item title="Time of death">
        <p style={{ margin: 0 }}>From CoinGecko minute candles (only minutes with a trade are returned). The last real trade is the last minute where the 24 h window meets the definition and the hour before it still had at least 1/{Math.round(1 / HOURLY_RATE_SHARE)} of the daily volume bar. Without that second rule, dust trades after a single burst kept tokens “alive” for up to a day. A token with a real trade in the last {ALIVE_AT_READ_HOURS} hours before we read it counts as still alive (censored).</p>
        <p style={{ margin: 0 }}>Limits: a candle says a minute had at least one trade, not how many, so we count traded minutes, a lower bound for trades; survival is slightly understated, never overstated. It also sets a measurement floor: a token needs {d.minTrades} (default) or {s.minTrades} (strict) traded minutes to count as alive, so no death earlier than that can be seen. <b>Median lifetime</b> is the age by which half of the tokens that ever had a real market were dead (Kaplan–Meier, tokens still alive count as alive). Candles do not show buyers, so the buyer condition is checked only in the daily pool snapshots.</p>
      </Item>
      <Item title="Survival curves">
        <p style={{ margin: 0 }}>Kaplan–Meier: cohorts have different ages, so a token launched yesterday counts while observed and is never counted as dead. Hourly for the first day, daily after. Every point shows how many tokens are still observed and alive. A point, a median lifetime or “alive at 24 h if alive at 1 h” is shown only with at least {MIN_ALIVE} sampled tokens still alive at that age; otherwise the page shows “–” and how many there are so far. A curve therefore ends at its last such hour and grows as the daily captures age (“observed for X days so far”). Shares carry 95% Wilson intervals. PumpSwap pools start at graduation, so the PumpSwap curve is conditional on graduating.</p>
      </Item>
      <Item title="Odds">
        <p style={{ margin: 0 }}>Baseline price: the volume-weighted price of minutes {LOTTERY_RULE.baselineFromMin}–{LOTTERY_RULE.baselineToMin} after launch (the first minutes belong to snipers and the launch bundle); tokens with no trade then are left out and counted. Peak: the highest price that held for two consecutive traded minutes, the first with at least {usd(LOTTERY_RULE.minMinuteUsd)} volume. A one-minute spike, for example when a pool is drained, is not a price anyone could sell at. “1 in N” is the inverse of the share, with the inverted 95% Wilson interval; “none of n” means the true odds are at best the bound shown. Prices are recorded from 2 Dec 2026.</p>
      </Item>
      <Item title="Market, dominance and history">
        <p style={{ margin: 0 }}><b>Meme dominance</b> = Solana memecoins&apos; market cap (CoinGecko category “Solana Meme”) ÷ SOL&apos;s market cap. <b>Stablecoin dominance</b> = USDC + USDT issued on Solana ÷ SOL&apos;s market cap. CoinGecko&apos;s “Solana Ecosystem” category is not used: it holds every token with a Solana contract, mostly multi-chain stablecoins and wrapped tokens.</p>
        <p style={{ margin: 0 }}>CoinGecko keeps no history of categories or per-chain supply, so we record both daily. Older memecoin history is <b>reconstructed</b> from the largest memecoins of the reconstruction day and understates the past (coins that died are missing); it is labelled wherever it appears. Single-day jumps of more than a quarter that revert the next day are coin-level data glitches and are replaced by the neighbours&apos; mean.</p>
      </Item>
      <Item title="SOL ETF">
        <p style={{ margin: 0 }}>Daily net flows and net assets of US spot SOL ETFs from SoSoValue. A day on which every fund reports exactly 0 is shown as a gap with the words “all funds reported 0”: SoSoValue returns the row, but we cannot tell a real zero from a day it did not publish. A value copied from the previous day is shown as <b>not published</b>. Neither is ever drawn as zero. Cumulative inflows are not shown, as the per-fund sums disagree with the total.</p>
      </Item>
      <Item title="Limits">
        <p style={{ margin: 0 }}>The sample covers pools CoinGecko indexes, so the very shortest-lived launches may be undercounted. Liquidity has no history, so “liquidity after graduation” is the latest read. Traits correlate with survival, they do not cause it. The Degen Index is calibrating until there are 14 days of daily data. Honeypot checks are not available on Solana.</p>
      </Item>
      <footer className="kpi-sub">Data by CoinGecko API (market, on-chain pools, minute OHLCV, Token Info, news) and SoSoValue (SOL ETF). Visual style after Coinlee; all code written from 1 Dec 2026.</footer>
    </div>
  );
}
