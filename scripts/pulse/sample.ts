/**
 * How many pools capture.ts samples per launchpad and capture window, and so how many pages it reads (20 pools a page,
 * systematic: pages spread evenly from a random start). weights.ts reads this to know how many pages of a backfill or
 * catch-up window were sampled: those windows cannot be told apart from the stored pools alone (4 December 2026).
 *
 * The daily sample changes over time, so it is kept with the UTC day it starts on: a catch-up window is weighted with
 * the sample that was in force when it was captured (changing the numbers in place would re-weight old windows).
 *
 * 2 December 2026 (hackathon key, about 1,950 pools a day): priority to pump.fun and PumpSwap; the small launchpads are
 * taken whole (they have fewer pools than the cap).
 * 6 December 2026 (about 3,150 pools a day, jobs' limit 15,000 calls): pump.fun doubled to 1,800, Raydium LaunchLab
 * every page (about 420 a day); Meteora DBC stays at 150 (it costs about 1.9 calls a read, its launch and graduated
 * pool, and almost none of it is alive at 24 h). Expected cost about 4.6 calls per sampled pool and day: capture 1.07,
 * two minute-candle reads in its first 48 hours 2 × 1.2, later reads of the alive and the 5 % dead check, snapshots.
 * A catch-up window is sampled like a daily one.
 */
/** "Every page": more than any launchpad has in a day. */
export const ALL = 1_000_000;

export const DAILY_SAMPLES: Array<{ from: string; sample: Record<string, number> }> = [
  { from: "2026-12-02", sample: { "pump-fun": 900, pumpswap: 550, "meteora-dbc": 150, "raydium-launchlab": 150, "bags-fm": 150, "letsbonk-fun": 100, heaven: 100, moonit: 100, "boop-fun": 100 } },
  { from: "2026-12-06", sample: { "pump-fun": 1_800, pumpswap: 550, "meteora-dbc": 150, "raydium-launchlab": ALL, "bags-fm": 150, "letsbonk-fun": 100, heaven: 100, moonit: 100, "boop-fun": 100 } },
];
/** The daily sample in force on a capture's UTC day (ISO time or day). */
export const dailySampleOn = (at: string) => (DAILY_SAMPLES.findLast((entry) => entry.from <= at.slice(0, 10)) ?? DAILY_SAMPLES[0]).sample;

/** The one-off backfill (1 December 2026): 7 windows of 24 h, unchanged since it ran. */
export const BACKFILL_SAMPLE: Record<string, number> = { "pump-fun": 50, pumpswap: 30, "letsbonk-fun": 10, "raydium-launchlab": 10, "meteora-dbc": 10, "bags-fm": 10, heaven: 10, moonit: 10, "boop-fun": 10 };

/** Pages capture.ts read from a window of `pages` pages, captured at `capturedAt`: the sample's pages, or all of them. */
export const pagesWanted = (kind: string, launchpad: string, pages: number, capturedAt: string) =>
  Math.min(pages, Math.ceil(((kind === "backfill" ? BACKFILL_SAMPLE : dailySampleOn(capturedAt))[launchpad] ?? 0) / 20));
