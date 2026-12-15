# Solankos — memecoin survival, measured

**Live app:** https://solankos.vercel.app  ·  **Demo video (2.5 min):** https://youtu.be/HeJ1DEWQ0Sw  ·  Built for the CoinGecko × Superteam **Long Tail** hackathon (Analytics, Data & Media)

About 43,600 new memecoins launch on Solana every day. Dashboards show the winners. Nobody measures the rest.

![Solankos Overview: how long does a memecoin really live?](docs/img/overview-hero.png)

Solankos does. Every day it takes a random sample of new launches from six Solana launchpads, follows each token until it dies, and turns that into survival curves, real odds and a report for any token you paste in.

> **Paste a token. See what usually happens to tokens like it.**

---

## What we found

*Numbers as of 15 Dec 2026, loose definition, 32,681 sampled launches since 30 Nov. The live app updates them every day.*

| | |
|---|---|
| **~93%** of new tokens never get a real market | 7.3% ever reach $500 of volume and 10 traded minutes in a 24 h window |
| **Half of the rest are dead in ~1.3 h** | median lifetime of tokens that ever had a real market |
| **Fewer than 1 in 100 live a week** | only 14 of 1,697 tokens old enough were still alive at 7 days |
| **1 in 56 doubled. 1 in 2,135 did 10×. Nobody did 100×.** | 5 of 8,044 measured tokens reached 10×, none 100×; from a realistic entry price (minutes 5–15), peaks before graduation only, weighted by launches |
| **Chasing the pump: ~22×** | pump.fun tokens already up 2–5× when you buy doubled again 11 in 100 times; tokens already falling, about 1 in 200. Momentum, not advice. |
| **"Graduation theater"** | on Meteora DBC and Bags most tokens "graduate" within minutes, into a new pool with a median of **$0.31** and **$0.31** of liquidity. A Raydium LaunchLab graduate's pool holds a median **$2.9k**. |
| **Launch hour doesn't matter** | χ² test on 23,300 pump.fun launches: the share that ever had a real market changes by hour only as much as chance would (p=0.10) |

![Odds: the lottery ladder by launchpad, from a realistic entry price](docs/img/odds-lottery-ladder.png)

---

## The Token report

Paste any Solana token address. Solankos finds its launchpad and age and shows a **fate card**:

![Token report, a live pump.fun token on its launchpad's survival curve](docs/img/token-report-alive.png)

- **Alive:** where the token sits on its launchpad's survival curve, how many tokens like it were still alive a day or two later, and how long half of them usually had left. Below that, how tokens with the same traits did (GT Score, socials, early trading, momentum, developer share), each marked better or worse from our measurements. Live signals sit separately (volume trend, holders, buy/sell, top traders exiting).
- **Dead:** when it died and how many launches were dead by then too, with the token's whole life on a minute chart.
- **No real market yet:** younger than 24 h and no real market so far: the share of its launchpad's tokens that ever got one (about 6 in 100 on pump.fun), and how tokens with the same traits did.
- **Never alive:** 24 h or older and it never had a real market, like ~94 in 100 pump.fun launches.
- **Graduated:** what usually happens after graduation and how its new pool compares with other graduates.
- **Survivor / Established:** past our curves; for established tokens, how rare that is.

Every number is a record of similar tokens in our sample, not a forecast.

---

## How it works

```
Daily capture (GitHub Actions, triggered by Vercel Cron)
  → random pages of new pools per launchpad (CoinGecko on-chain megafilter)
  → token info at capture, within a day of launch (GT Score, socials, holders, developer share)
  → lifetimes: minute/hour OHLCV re-read until each token dies
  → survival (Kaplan–Meier), odds, traits, graduations
  → cached in Postgres (Neon) → Next.js app on Vercel
```

- **Sampling:** a systematic sample of whole megafilter pages per launchpad: pages spaced evenly through the day from a random start, so every new pool has the same chance, active or not. Numbers about all new tokens weight each token by pages indexed / pages sampled in its capture window, so each launchpad counts by its real launch volume.
- **"Alive":** two definitions. **Loose:** ≥ $500 volume and ≥ 10 traded minutes in a 24 h window, still trading at 1/24 of that volume in the last hour. **Strict:** ≥ $5,000 and ≥ 25 minutes, same hourly pace. Switch them in the sidebar.
- **Statistics:** Kaplan–Meier survival curves, Wilson 95% intervals (effective n for weighted shares), and a ≥ 5 rule: no percentage or "1 in N" is shown on fewer than 5 hits; below that the app writes "k of n".
- **Audit:** `scripts/pulse/audit.ts` recomputes the numbers on the pages (559 at the last run) independently from the database and fails if any of them differs.
- **Honest limits:** deaths under ~10 minutes can't be seen; traits are associations, not causes; graduation is read from CoinGecko pools; the sample starts 30 Nov 2026.

---

## Built on the CoinGecko API

| Endpoint | What Solankos uses it for |
|---|---|
| `/onchain/pools/megafilter` | The daily sample: new pools per launchpad in each capture window, sorted by creation time, and how many pages each launchpad has. |
| `/onchain/networks/solana/tokens/{address}/info` | Token traits at capture (GT Score, socials, holders, developer share, launchpad details) and the Token report's Token Info. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute` | Lifetimes: minute candles re-read until each sampled token dies; the Token report's live status and Life chart. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Hourly candles of graduates' new pools; the Token report's 7D and 30D chart and volume half-life. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/day` | The Token report's ALL chart, read only when picked. |
| `/onchain/networks/solana/pools/multi/{pools}` | Daily refresh of every tracked pool and its graduation, 30 pools a call. |
| `/onchain/networks/solana/tokens/{address}` | The Token report: the token and its top pools. |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Stablecoins and wSOL on the Market page, and which "Try one" tokens open in the Token report. |
| `/onchain/networks/solana/tokens/{address}/holders_chart` | The Token report: holders per day. |
| `/onchain/networks/solana/tokens/{address}/top_traders` | The Token report: top 50 traders by realized profit. |
| `/onchain/networks/solana/trending_pools`, `/onchain/networks/solana/pools` | Highlights: trending pools and top pools by 24 h volume. |
| `/coins/markets` | Solana meme coins (Market movers and memecoin market cap), and a listed token's rank, market cap and all-time high in the Token report. |
| `/coins/categories` | Solana meme coin market cap and dominance, live and in the daily market history. |
| `/simple/price` | SOL price and market cap. |
| `/coins/solana/market_chart`, `/coins/{id}/market_chart` | The SOL price chart, and a one-time rebuild of the memecoin market cap history. |
| `/coins/{id}` | Opening a Token report from a listed coin: its Solana mint address. |
| `/news` | The News page: Solana and memecoin news. |
| `/key` | The daily job: the month's remaining quota, which sets the day's call limit. |

About 12,500 calls a day for the sample, plus a daily reserve for the Token report.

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

### Install and run

Needs Node 24 (the local database uses the built-in `node:sqlite`) and a CoinGecko Pro API key (Analyst plan or
higher; the sample reads the on-chain megafilter). No database server: without `PULSE_DATABASE_URL` everything goes
into a local SQLite file, `data/pulse.sqlite`.

```sh
npm install
cp .env.example .env      # then fill in COINGECKO_PRO_API_KEY
npm run seed              # a small first sample: about 450 CoinGecko calls, 3–5 minutes
npm run dev               # http://localhost:3001
```

`npm run seed` captures the last 24 hours of launches at a small size (about 180 tokens: 60 pump.fun, the other
launchpads 10–40 each), reads their lifetimes and builds the pages' data. Every page then works, the Token report
included, but its numbers come from this small sample, not from the live site's 30,000 tokens, and many show
“too few tokens” until more days are captured.

For the full sample, run the daily job once a day (as production does):

```sh
npx tsx scripts/pulse/daily.ts              # capture, lifetimes and the pages' data (about 12,500 calls a day, 30 min to 2 h)
npx tsx scripts/pulse/daily.ts --cache-only # only recompute the pages' data from the database (no API calls)
```

The Token report's token data and the market numbers are read live from CoinGecko.

### Environment

| Variable | Needed for |
|---|---|
| `COINGECKO_PRO_API_KEY` | everything: CoinGecko Pro (Analyst plan or higher) |
| `PULSE_DATABASE_URL` | optional: Postgres (Neon) instead of the local SQLite file |
| `PULSE_SITE_URL` | optional: the public address in links and share images (default https://solankos.vercel.app) |
| `SOSOVALUE_API_KEY` | optional: the daily job's ETF step, no longer shown on the pages |
| `CRON_SECRET`, `GITHUB_DISPATCH_TOKEN` | deployment only: Vercel's 18:17 UTC cron starts the daily GitHub workflow |

Keys stay on the server; none reaches the browser.

### In production

- Vercel hosts the app; Neon (Postgres) holds the data.
- `.github/workflows/daily.yml` runs the daily job (started by Vercel Cron through `app/api/cron/daily`, with a GitHub
  schedule as fallback). Its secrets: `COINGECKO_PRO_API_KEY`, `PULSE_DATABASE_URL`, `SOSOVALUE_API_KEY`.
- The job sets its own daily call limit from the month's remaining CoinGecko quota, keeping a reserve for the live pages
  (`scripts/pulse/budget.ts`).

### Checks

```sh
npm run check   # types, lint, tests, no secrets in git
```

---

## About

Built solo by Matej ([@CoinleeBobi](https://x.com/CoinleeBobi)) from 1 to 15 Dec 2026. Data by CoinGecko API. Not financial advice.

Visual style after Coinlee; all code written from 1 December 2026.
