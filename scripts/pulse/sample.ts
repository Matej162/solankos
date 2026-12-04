/**
 * How many pools capture.ts samples per launchpad and capture window, and so how many pages it reads (20 pools a page,
 * systematic: pages spread evenly from a random start). weights.ts reads this to know how many pages of a backfill or
 * catch-up window were sampled: those windows cannot be told apart from the stored pools alone (4 December 2026).
 *
 * Daily sample per launchpad (raised 2 December 2026 for the hackathon key, about 1,950 pools a day). Measured cost
 * per sampled pool at steady state: capture 1.10 + minute candles 1.18 + 22 days of snapshots 0.87 ≈ 3.2 calls a day,
 * so about 6,300 calls a day against the jobs' limit of 8,000 (limitFromQuota keeps 2,500 a day for the app).
 * Priority to pump.fun and PumpSwap; the small launchpads are taken whole (they have fewer pools than the cap).
 * A catch-up window is sampled like a daily one.
 */
export const DAILY_SAMPLE: Record<string, number> = {
  "pump-fun": 900,
  pumpswap: 550,
  "meteora-dbc": 150,
  "raydium-launchlab": 150,
  "bags-fm": 150,
  "letsbonk-fun": 100,
  heaven: 100,
  moonit: 100,
  "boop-fun": 100,
};
/** The one-off backfill (1 December 2026): 7 windows of 24 h, unchanged since it ran. */
export const BACKFILL_SAMPLE: Record<string, number> = { "pump-fun": 50, pumpswap: 30, "letsbonk-fun": 10, "raydium-launchlab": 10, "meteora-dbc": 10, "bags-fm": 10, heaven: 10, moonit: 10, "boop-fun": 10 };

/** Pages capture.ts reads from a window of `pages` pages: the sample's pages, or all of them when there are fewer. */
export const pagesWanted = (kind: string, launchpad: string, pages: number) =>
  Math.min(pages, Math.ceil(((kind === "backfill" ? BACKFILL_SAMPLE : DAILY_SAMPLE)[launchpad] ?? 0) / 20));
