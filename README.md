# Solankos

How long do new Solana tokens live? Solankos samples new launches on every Solana launchpad each day, follows them minute
by minute and shows survival curves, the odds of a launch, launchpads compared, the memecoin market and a live Token
report for any Solana token address.

Live: https://solankos.vercel.app · Built for the CoinGecko "Long Tail" Solana hackathon (Analytics, Data & Media).
Data by CoinGecko API.

How we measure (sample, when a token counts as alive, Strict and Loose definitions): [docs/kako-merimo.md](docs/kako-merimo.md)
and the site's Method page.

## Run it locally

Needs Node 24 (the local database uses the built-in `node:sqlite`).

```sh
npm install
cp .env.example .env      # then fill in COINGECKO_PRO_API_KEY
npm run dev               # http://localhost:3001
```

Without `PULSE_DATABASE_URL` the app and the jobs use a local SQLite file, `data/pulse.sqlite`, which the daily job
creates. Until its first run the pages, the Token report included (it compares a token with the measured curves), say
they could not load their data. Run the job once:

```sh
npx tsx scripts/pulse/daily.ts              # capture, lifetimes and the pages' cache (uses CoinGecko calls)
npx tsx scripts/pulse/daily.ts --cache-only # only recompute the pages' cache from the database (no API calls)
```

The Token report's token data and the market numbers are read live from CoinGecko.

## Environment

| Variable | Needed for |
|---|---|
| `COINGECKO_PRO_API_KEY` | everything: CoinGecko Pro (Analyst plan or higher) |
| `PULSE_DATABASE_URL` | optional: Postgres (Neon) instead of the local SQLite file |
| `PULSE_SITE_URL` | optional: the public address in links and share images (default https://solankos.vercel.app) |
| `SOSOVALUE_API_KEY` | optional: the daily job's ETF step, no longer shown on the pages |
| `CRON_SECRET`, `GITHUB_DISPATCH_TOKEN` | deployment only: Vercel's 18:17 UTC cron starts the daily GitHub workflow |

Keys stay on the server; none reaches the browser.

## In production

- Vercel hosts the app; Neon (Postgres) holds the data.
- `.github/workflows/daily.yml` runs the daily job (started by Vercel Cron through `app/api/cron/daily`, with a GitHub
  schedule as fallback). Its secrets: `COINGECKO_PRO_API_KEY`, `PULSE_DATABASE_URL`, `SOSOVALUE_API_KEY`.
- The job sets its own daily call limit from the month's remaining CoinGecko quota, keeping a reserve for the live pages
  (`scripts/pulse/budget.ts`).

## Checks

```sh
npm run check   # types, lint, tests, no secrets in git
```

## Credits

Visual style after Coinlee; all code written from 1 December 2026.
