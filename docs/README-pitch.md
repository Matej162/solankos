# Solankos — memecoin survival, measured

**Live app:** https://solankos.vercel.app  ·  **Demo video (3 min):** [VIDEO_LINK]  ·  Built for the CoinGecko × Superteam **Long Tail** hackathon (Analytics, Data & Media)

About 43,000 new memecoins launch on Solana every day. Dashboards show the winners. Nobody measures the rest.

Solankos does. Every day it takes a random sample of new launches from six Solana launchpads, follows each token until it dies, and turns that into survival curves, real odds and a report for any token you paste in.

> **Paste a token. See what usually happens to tokens like it.**

---

## What we found

*Numbers as of 14 Dec 2026, loose definition, ~30,000 sampled launches since 30 Nov. The live app updates them every day.*

| | |
|---|---|
| **~93%** of new tokens never get a real market | 7.4% ever reach $500 of volume and 10 traded minutes in a 24 h window |
| **Half of the rest are dead in ~1.3 h** | median lifetime of tokens that ever had a real market |
| **About 1 in 100 live a week** | only 11 of 1,101 tokens old enough were still alive at 7 days |
| **1 in 56 doubled. 4 of 7,336 did 10×. Nobody did 100×.** | from a realistic entry price (minutes 5–15), peaks before graduation only |
| **Chasing the pump: ~24×** | tokens already up 2–5× when you buy doubled again 12 in 100 times; tokens already falling, about 1 in 210. Momentum, not advice. |
| **"Graduation theater"** | on Meteora DBC and Bags most tokens "graduate" within minutes, into a new pool with a median of **$0.38** and **$0.33** of liquidity. A Raydium LaunchLab graduate's pool holds a median **$3.2k**. |
| **Launch hour doesn't matter** | χ² test on 21,500 pump.fun launches: no hour beats chance |

---

## The Token report

Paste any Solana token address. Solankos finds its launchpad and age and shows a **fate card**:

- **Alive:** where the token sits on its launchpad's survival curve, how many tokens like it were still alive a day or two later, and how long half of them usually had left. Below that, how tokens with the same traits did (GT Score, socials, early trading, momentum, developer share), each marked better or worse from our measurements. Live signals sit separately (volume trend, holders, buy/sell, top traders exiting).
- **Dead:** when it died and how many launches were dead by then too, with the token's whole life on a minute chart.
- **Never alive:** it never had a real market, like ~94 in 100 pump.fun launches.
- **Graduated:** what usually happens after graduation and how its new pool compares with other graduates.
- **Survivor / Established:** past our curves; for established tokens, how rare that is.

Every number is a record of similar tokens in our sample, not a forecast.

---

## How it works

```
Daily capture (GitHub Actions, triggered by Vercel Cron)
  → random pages of new pools per launchpad (CoinGecko on-chain megafilter)
  → token info at launch (GT Score, socials, holders, developer share)
  → lifetimes: minute/hour OHLCV re-read until each token dies
  → survival (Kaplan–Meier), odds, traits, graduations
  → cached in Postgres (Neon) → Next.js app on Vercel
```

- **Sampling:** random megafilter pages per launchpad, weighted by pages in each capture window, so big and small launchpads are comparable.
- **"Alive":** two definitions. **Loose:** ≥ $500 volume and ≥ 10 traded minutes in a 24 h window. **Strict:** ≥ $5,000 and ≥ 25 minutes. Switch them in the sidebar.
- **Statistics:** Kaplan–Meier survival curves, Wilson 95% intervals (effective n for weighted shares), and a ≥ 5 rule: no percentage or "1 in N" is shown on fewer than 5 hits; below that the app writes "k of n".
- **Audit:** `scripts/pulse/audit.ts` recomputes every number on every page independently and fails if anything differs.
- **Honest limits:** deaths under ~10 minutes can't be seen; traits are associations, not causes; graduation is read from CoinGecko pools; the sample starts 30 Nov 2026.

---

## Built on the CoinGecko API

[ENDPOINT_TABLE — endpoint | what Solankos uses it for]

About [CALLS_PER_DAY] calls a day for the sample, plus a reserve so the Token report always works.

---

## Solana launchpads covered

pump.fun (and PumpSwap graduates) · Raydium LaunchLab · Meteora DBC · Bags · LetsBonk · Moonit

---

## What's next

- **Wallet clusters:** find wallets that launch and dump token after token, and flag their new launches in the Token report.
- **First-hour buyers:** who buys in the first hour, and whether that predicts survival.
- **Longer curves:** 30-day survival as the sample grows.
- **Alerts and an API:** "tell me when a token like this one usually dies", and survival data for other apps.

---

## Run it yourself

[TECHNICAL_SECTION — existing install, env, daily run and checks]

---

## About

Built solo by [NAME] ([X_HANDLE]) from 1 to 15 Dec 2026. Data by CoinGecko API. Not financial advice.
