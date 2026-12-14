import assert from "node:assert/strict";
import { gapText, lotteryMultiple, noGapText, traitCompare, traitOneBand } from "../../lib/core/odds.ts";
import { DEFINITIONS, lifetime } from "../../lib/core/survival-rules.ts";
import { openDb } from "../pulse/db.ts";
import { etfPanel } from "../pulse/etf-panel.ts";
import { wilson } from "../pulse/insights.ts";
import { kaplanMeier, medianHours } from "../pulse/survival.ts";
import { aliveAt, launchWeights, launchWindows, weightedKM, weightedQuantile, weightedShare, windowKey } from "../pulse/weights.ts";
import { H, holes, NEW_SCHEDULE_FROM, planCapture, runSpan, spanNote, union, type Span, type Window } from "../pulse/windows.ts";
import { bestOf, pickBest } from "../../lib/core/best.ts";
import { outlook } from "../../lib/core/outlook.ts";
import { insightFor, INSIGHT_ORDER, pickInsight, planPicks } from "../../lib/core/insight.ts";
import { gatedQuantile } from "../pulse/workspace.ts";
import { dexName, isStablePair, launchOf, poolsShowMarket } from "../../lib/core/pools.ts";
import { windowSpans } from "../pulse/cache.ts";
import { holderShares, sumFlow, sumHourly, tradersSummary, volumeHalfLife } from "../../lib/core/token-metrics.ts";
import { lastMonday } from "../../lib/core/week.ts";

/** Tests of the calculations every page shows (no API calls). Run by `npm run check`. */
let passed = 0;
const test = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); passed += 1; } catch (error) { console.error(`FAIL ${name}`); throw error; }
};
const C = 1_000_000, OBS = C + 5 * 86_400, D = DEFINITIONS.default, S = DEFINITIONS.strict;
const minutes = (n: number, every: number, volume: number, start = C, close?: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ t: start + every * i, volume, close: close ? close(i) : null }));

await test("lifetime: a 20-minute burst dies at ~20 min", () => {
  const l = lifetime(minutes(20, 60, 100), C, OBS, D);
  assert.equal(l.everAlive, true); assert.equal(l.censored, false); assert.ok(Math.abs(l.hours - 1 / 3) < 0.01);
});
await test("lifetime: dust after a burst does not extend life (hourly pace rule)", () => {
  const l = lifetime([...minutes(20, 60, 100), ...minutes(20, 3600, 1, C + 7200)], C, OBS, D);
  assert.ok(l.hours < 0.4, `hours ${l.hours}`);
});
await test("lifetime: one big minute is never alive (needs 10 traded minutes)", () => {
  assert.equal(lifetime([{ t: C, volume: 10_000 }], C, OBS, D).everAlive, false);
});
await test("lifetime: steady 30 $/h for two days lives ~47 h", () => {
  const l = lifetime(minutes(48, 3600, 30), C, OBS, D);
  assert.ok(Math.abs(l.hours - 47.02) < 0.05, `hours ${l.hours}`);
});
await test("lifetime: still trading at read time is censored", () => {
  const l = lifetime(minutes(200, 600, 50, OBS - 600 * 199), C, OBS, D);
  assert.equal(l.censored, true); assert.equal(l.hours, 120);
});
await test("lifetime: strict needs 25 traded minutes and 5,000 $", () => {
  assert.equal(lifetime(minutes(20, 60, 100), C, OBS, S).everAlive, false);
  assert.equal(lifetime(minutes(30, 60, 200), C, OBS, S).everAlive, true);
});
await test("Kaplan–Meier with censoring", () => {
  const lives = [{ hours: 1, censored: false, everAlive: true }, { hours: 2, censored: false, everAlive: true }, { hours: 3, censored: true, everAlive: true }, { hours: 4, censored: false, everAlive: true }];
  const p = kaplanMeier(lives, [1, 2, 3, 4]);
  assert.deepEqual(p.map((x) => x.survival), [0.75, 0.5, 0.5, 0]);
  assert.equal(medianHours(lives), 2);
});
await test("Wilson interval", () => {
  const w = wilson(5, 10);
  assert.ok(Math.abs(w.low - 23.66) < 0.05 && Math.abs(w.high - 76.34) < 0.05, JSON.stringify(w));
  assert.equal(wilson(0, 406).pct, 0); assert.ok(wilson(0, 406).high > 0.9);
});
await test("lottery: a one-minute spike is not a peak", () => {
  const base = minutes(10, 60, 100, C + 300, () => 1);
  const spike = [{ t: C + 1200, volume: 500, close: 1000 }, { t: C + 1260, volume: 100, close: 1.2 }];
  assert.ok(Math.abs(lotteryMultiple([...base, ...spike], C)! - 1.2) < 1e-9);
});
await test("lottery: a price held two minutes counts; no trade in minutes 5–15 is excluded", () => {
  const base = minutes(10, 60, 100, C + 300, () => 1);
  assert.equal(lotteryMultiple([...base, { t: C + 1200, volume: 500, close: 12 }, { t: C + 1260, volume: 80, close: 11 }], C), 11);
  assert.equal(lotteryMultiple(minutes(3, 60, 100, C, () => 1), C), null);
});
await test("ETF panel: a published 0 is 0; a copied or missing day is 'not published'; the funds' sum stands in for a missing summary row", async () => {
  const db = await openDb("pglite:memory");
  await db.insertMany("etf_funds", ["ticker", "name", "exchange", "first_seen", "last_seen"], [["AAA", "A", "X", "d", "d"], ["BBB", "B", "X", "d", "d"]]);
  const day = (t: string, date: string, flow: number, assets: number) => [t, date, flow, assets, "f"];
  await db.insertMany("etf_fund_days", ["ticker", "date", "net_inflow", "net_assets", "fetched_at"], [
    day("AAA", "2026-11-02", 0, 100), day("BBB", "2026-11-02", 0, 50),
    day("AAA", "2026-11-03", 5.5, 105), day("BBB", "2026-11-03", 0, 51),
    day("AAA", "2026-11-04", 5.5, 110), day("BBB", "2026-11-04", -1, 52),
    day("AAA", "2026-11-05", 2, 112), day("BBB", "2026-11-05", 1, 53),
    day("AAA", "2026-11-06", 3, 115),
  ]);
  await db.insertMany("etf_summary_days", ["date", "total_net_inflow", "total_net_assets", "fetched_at"], [["2026-11-02", 0, 150, "f"], ["2026-11-03", 5.5, 156, "f"], ["2026-11-04", 4.5, 162, "f"]]);
  const p = await etfPanel(db);
  await db.close();
  /* every fund 0 (8 December 2026): SoSoValue publishes such a day as $0.00, so it is 0, not a gap */
  assert.equal(p.days[0].total.flow.value, 0); assert.equal(p.days[0].funds.AAA.flow.value, 0); assert.equal(p.days[0].total.assets.value, 150);
  assert.equal(p.days[1].funds.BBB.flow.value, 0, "a fund's 0 on a day another fund reported is a real 0");
  assert.equal(p.days[2].funds.AAA.flow.reason, "duplicate"); assert.equal(p.days[2].total.flow.reason, "duplicate");
  /* no summary row, every fund reported: the sum; one fund missing: no total */
  assert.equal(p.days[3].total.flow.value, 3); assert.equal(p.days[3].total.assets.value, 165);
  assert.equal(p.days[4].total.flow.reason, "missing"); assert.equal(p.days[4].funds.BBB.flow.reason, "missing");
});

await test("weights: equal weights give the plain Kaplan–Meier, median and share", () => {
  const lives = [0.5, 1.5, 2, 3, 5, 8].map((hours, i) => ({ hours, censored: i % 3 === 2, everAlive: true }));
  const at = [0, 1, 2, 4, 6, 10];
  const plain = kaplanMeier(lives, at), weighted = weightedKM(lives.map((l) => ({ ...l, w: 7 })), at);
  plain.forEach((p, i) => { assert.ok(Math.abs(p.survival - weighted[i].survival) < 1e-12); assert.equal(p.atRisk, weighted[i].atRisk); });
  assert.equal(weightedQuantile(lives.map((l) => ({ ...l, w: 3 })), 0.5), medianHours(lives));
  const share = weightedShare([true, false, false, true].map((x) => ({ x, w: 2 })));
  assert.equal(share.pct, 50); assert.equal(share.nEff, 4); assert.ok(Math.abs(share.low - wilson(2, 4).low) < 1e-9);
});
await test("weights: a pool counts pages indexed / pages sampled of its launchpad and capture window; PumpSwap is no launch", () => {
  const p = (address: string, launchpad: string, pages: number, day = "2026-12-02", page = 1, kind = "daily", cohort = "2026-12-01") => ({ address, launchpad, capture_kind: kind, cohort_day: cohort, captured_at: `${day}T18:00:00Z`, sample_pages_total: pages, sample_page: page });
  const pools = [p("a", "pump-fun", 100), p("b", "pump-fun", 100, "2026-12-02", 51), p("c", "bags-fm", 2), p("d", "pumpswap", 10), p("e", "pump-fun", 50, "2026-12-03")];
  const w = launchWeights(pools);
  /* 100 pages, 2 sampled: each pool stands for 50; Bags 2 pages, 1 sampled: 2 */
  assert.equal(w.get("a"), 50); assert.equal(w.get("b"), 50); assert.equal(w.get("c"), 2); assert.equal(w.get("e"), 50);
  /* a backfill window cut at midnight: the 2 pools of the second day weigh the same as the 18 of the first (36 pages, 1 sampled) */
  const cut = [...Array.from({ length: 18 }, (_, i) => p(`x${i}`, "raydium-launchlab", 36, "2026-12-01", 7, "backfill", "2026-11-27")), p("y1", "raydium-launchlab", 36, "2026-12-01", 7, "backfill", "2026-11-28"), p("y2", "raydium-launchlab", 36, "2026-12-01", 7, "backfill", "2026-11-28")];
  const wc = launchWeights(cut);
  assert.equal(wc.get("x0"), 36); assert.equal(wc.get("y1"), 36);
  /* two backfill windows on one creation day (7 and 31 pages, 1 sampled each) keep their own weights */
  const two = launchWeights([p("s1", "raydium-launchlab", 7, "2026-12-01", 1, "backfill", "2026-11-24"), p("s2", "raydium-launchlab", 31, "2026-12-01", 31, "backfill", "2026-11-24")]);
  assert.equal(two.get("s1"), 7); assert.equal(two.get("s2"), 31);
  /* a pool without candles yet: the measured pools of its group stand in for it */
  const wm = launchWeights([p("m1", "pump-fun", 100), p("m2", "pump-fun", 100)], (address) => address === "m1");
  assert.equal(wm.get("m1"), 200); assert.equal(wm.has("m2"), false);
  /* a catch-up window takes the sample in force on its capture day (sample.ts): LaunchLab 150 (8 of 21 pages) before
   * 6 December, every page from then; pump.fun 900 (45 pages) before, 1,800 (90) from then */
  const cu = launchWeights([p("k1", "raydium-launchlab", 21, "2026-12-04", 1, "catchup", "2026-12-03"), p("k2", "raydium-launchlab", 21, "2026-12-07", 1, "catchup", "2026-12-06"),
    p("k3", "pump-fun", 1800, "2026-12-04", 1, "catchup", "2026-12-03"), p("k4", "pump-fun", 1800, "2026-12-07", 1, "catchup", "2026-12-06")]);
  assert.equal(cu.get("k1"), 21 / 8); assert.equal(cu.get("k2"), 1); assert.equal(cu.get("k3"), 40); assert.equal(cu.get("k4"), 20);
  const windows = launchWindows(pools);
  assert.deepEqual(windows.map((x) => [x.key, x.launches, x.sampled]), [["daily|2026-12-02", 2040, 3], ["daily|2026-12-03", 1000, 1]]);
});

await test("minimum alive: a median with fewer than 5 tokens alive at it is not shown", () => {
  /* 8 tokens dying at 1..8 h: median 4 h with 4 alive after it, so hidden; 12 tokens: median 6 h, 6 alive, shown */
  const lives = (n: number) => Array.from({ length: n }, (_, i) => ({ hours: i + 1, censored: false, everAlive: true, w: 1 }));
  assert.equal(aliveAt(lives(8), 4), 4); assert.equal(gatedQuantile(lives(8), 0.5), null);
  assert.equal(gatedQuantile(lives(12), 0.5), 6);
});
await test("best launchpad: the top contender is named only if it passes; a lower one is never named instead", () => {
  const b = (alive: number, known: number, top: number | null) => ({ alive, known, topWindowShare: top });
  /* Meteora 33% fails the window check: LetsBonk 9% must not be named best */
  const week = [{ lp: "meteora-dbc", pct: 32.9, b: b(46, 140, 0.74) }, { lp: "letsbonk-fun", pct: 9.2, b: b(6, 65, 0.5) }];
  assert.equal(pickBest(week, (x) => x.pct, (x) => x.b), null);
  /* fewer than 5 alive is no contender: the next one is named (a second launchpad passes the rule too) */
  const day = [{ lp: "bags-fm", pct: 50, b: b(2, 4, null) }, { lp: "meteora-dbc", pct: 9, b: b(9, 100, null) }, { lp: "pump-fun", pct: 2, b: b(18, 900, null) }];
  assert.equal(pickBest(day, (x) => x.pct, (x) => x.b)?.lp, "meteora-dbc");
  /* only one launchpad passes (5 December 2026): "best" only by sample size, so none is named */
  const alone = [{ lp: "pump-fun", pct: 0.3, b: b(5, 2591, 0.4) }, { lp: "meteora-dbc", pct: 0, b: b(0, 300, 0) }];
  assert.equal(pickBest(alone, (x) => x.pct, (x) => x.b), null);
  assert.equal(bestOf(alone, (x) => x.pct, (x) => x.b).reason, "fewLaunchpads");
});

await test("outlook: plain k of n from the token's grid hour, Wilson on the same counts, too few past the end", () => {
  /* alive at each grid hour; pairs[a][b] = [k, n]: of the tokens alive at a read >= b h after creation, k alive at b */
  const alive = { 2: 16, 3: 12, 4: 10, 5: 9, 6: 8, 7: 3 };
  const pairs = { 2: { 3: [12, 15], 4: [10, 14], 5: [9, 14], 6: [8, 16], 7: [3, 12] } } as Record<number, Record<number, [number, number]>>;
  const o = outlook(2.7, pairs, alive);
  assert.equal(o.kind, "ok");
  if (o.kind !== "ok") return;
  assert.equal(o.from, 2); /* compared at 2 h, the grid hour not after 2.7 h */
  assert.equal(o.to, 6); /* 7 h has k = 3 < 5 */
  assert.deepEqual([o.head.k, o.head.n, o.head.share], [8, 16, 0.5]);
  assert.ok(Math.abs(o.head.low - 28.0) < 0.1 && Math.abs(o.head.high - 72.0) < 0.1); /* Wilson 8 of 16 */
  assert.deepEqual(o.halfGone, { at: 6, after: 4 });
  assert.deepEqual(o.horizons.map((h) => h.to), [3, 5, 6]); /* A+1, A+3 and the last shown hour */
  assert.deepEqual(outlook(6.5, { 6: { 7: [3, 9] } }, alive), { kind: "tooFew", from: 6, at: 7, k: 3 });
  assert.deepEqual(outlook(24.5, pairs, { 24: 1 }), { kind: "tooFew", from: 24, at: 24, k: 1 }); /* hourly grid: 24.5 h → 24 h */
});

test("traits: best vs worst band, × gap only with 30 tokens per band and 5 alive in the better one", () => {
  /* GT Score of pump.fun on production, 6 Dec 2026: 70 or higher has 3 tokens and is not shown */
  const gt = [
    { label: "Under 40", k: 19, n: 2081, pct: (19 / 2081) * 100, k24: 2, pct24: (2 / 2081) * 100 },
    { label: "40–70", k: 36, n: 573, pct: (36 / 573) * 100, k24: 4, pct24: (4 / 573) * 100 },
    { label: "70 or higher", k: 3, n: 3, pct: 100, k24: 1, pct24: 100 / 3 },
  ];
  const c = traitCompare(gt, "ever");
  assert.equal(c.shown.length, 2);
  assert.equal(c.best?.label, "40–70");
  assert.equal(c.worst?.label, "Under 40");
  assert.equal(gapText(c.gap!), "6.9×");
  /* at 24 h the better band has 4 alive: no gap */
  assert.equal(traitCompare(gt, "alive24").gap, null);
  /* a band under 30 tokens: nothing to compare */
  assert.equal(traitCompare([{ label: "a", k: 9, n: 29, pct: 31 }, { label: "b", k: 1, n: 400, pct: 0.25 }], "ever").gap, null);
  /* the better band under 5 alive: no gap */
  assert.equal(traitCompare([{ label: "a", k: 4, n: 40, pct: 10 }, { label: "b", k: 1, n: 400, pct: 0.25 }], "ever").gap, null);
  assert.equal(gapText(22.4), "22×");
  /* both bands need 5 alive (7 Dec 2026): production early trading, weighted, 14 of 567 against 1 of 2,710 gave "1597×" */
  const early = traitCompare([{ label: "10–15 min", k: 14, n: 567, pct: 3.9 }, { label: "0–2 min", k: 1, n: 2710, pct: 0.00244 }], "ever");
  assert.equal(early.gap, null);
  assert.equal(noGapText(early, String), "few alive in the lower band · 1 of 2710");
  assert.equal(noGapText(traitCompare([{ label: "a", k: 6, n: 139, pct: 4.3 }, { label: "b", k: 0, n: 1871, pct: 0 }], "ever"), String), "none alive in the lower band · 0 of 1871");
  /* the better band under 5: no counts line, "no clear difference yet" */
  assert.equal(noGapText(traitCompare([{ label: "a", k: 4, n: 40, pct: 10 }, { label: "b", k: 1, n: 400, pct: 0.25 }], "ever"), String), null);
  /* top 10: one band holds 90 % and the rest fewer than 30 → one sentence */
  assert.equal(traitOneBand([{ label: "Under 30%", k: 0, n: 0, pct: null }, { label: "30–60%", k: 0, n: 12, pct: 0 }, { label: "Over 60%", k: 30, n: 1834, pct: 1.6 }])?.label, "Over 60%");
});

await test("Highlights pools: stablecoin pairs left out, look-alike letters too", () => {
  assert.equal(isStablePair("USDT / USDC 0.01%"), true);
  assert.equal(isStablePair("ՍЅᎠТ / ՍЅᎠТ"), true);
  assert.equal(isStablePair("SOL / USDC"), false);
  assert.equal(isStablePair("TRUMP / USDC"), false);
});

await test("launches chart: window bounds of daily, catch-up and backfill windows", async () => {
  const runs = [
    { job: "capture-backfill", started_at: "2026-12-01T17:56:09Z", finished_at: "2026-12-01T18:19:35Z", note: null },
    { job: "capture-catchup", started_at: "2026-12-06T01:05:00Z", finished_at: "2026-12-06T01:20:00Z", note: "window 24-48h" },
  ];
  const db = { all: async () => runs } as unknown as Parameters<typeof windowSpans>[0];
  const pool = (capture_kind: string, cohort_day: string, captured_at: string) => ({ capture_kind, cohort_day, captured_at, launchpad: "pump-fun" }) as unknown as Parameters<typeof windowSpans>[1][number];
  const pools = [pool("daily", "2026-12-04", "2026-12-05T01:00:30Z"), pool("catchup", "2026-12-04", "2026-12-06T01:06:00Z"), pool("backfill", "2026-11-29", "2026-12-01T18:00:00Z")];
  const windows = [
    { key: "daily|2026-12-05", kind: "daily", day: "2026-12-05", capturedFrom: "2026-12-05T01:00:30Z", launches: 0, sampled: 0, byLaunchpad: {} },
    { key: "catchup|2026-12-04", kind: "catchup", day: "2026-12-04", capturedFrom: null, launches: 0, sampled: 0, byLaunchpad: {} },
    { key: "backfill|2026-11-29", kind: "backfill", day: "2026-11-29", capturedFrom: null, launches: 0, sampled: 0, byLaunchpad: {} },
  ];
  const spans = await windowSpans(db, pools, windows);
  assert.deepEqual(spans.get("daily|2026-12-05"), { from: "2026-12-04T01:00:30.000Z", to: "2026-12-05T01:00:30Z" });
  assert.deepEqual(spans.get("catchup|2026-12-04"), { from: "2026-12-04T01:05:00.000Z", to: "2026-12-05T01:05:00.000Z" });
  assert.deepEqual(spans.get("backfill|2026-11-29"), { from: "2026-11-28T17:56:09.000Z", to: "2026-11-29T17:56:09.000Z" });
});

await test("capture windows: an exact span on the pools wins, and a new catch-up keeps its own key", async () => {
  const db = { all: async () => [] } as unknown as Parameters<typeof windowSpans>[0];
  const span = "2026-12-08T07:31:15.000Z/2026-12-08T18:19:00.000Z";
  const p = { capture_kind: "catchup", cohort_day: "2026-12-08", captured_at: "2026-12-08T18:20:00Z", launchpad: "pump-fun", capture_window: span, address: "a", sample_pages_total: 10 };
  const key = windowKey(p);
  assert.equal(key, `catchup|2026-12-08|${span}`);
  const old = { ...p, capture_window: null, address: "b" };
  assert.equal(windowKey(old), "catchup|2026-12-08");
  const spans = await windowSpans(db, [p] as unknown as Parameters<typeof windowSpans>[1], [{ key, kind: "catchup", day: "2026-12-08", capturedFrom: null, launches: 0, sampled: 0, byLaunchpad: {} }]);
  assert.deepEqual(spans.get(key), { from: "2026-12-08T07:31:15.000Z", to: "2026-12-08T18:19:00.000Z" });
});

await test("capture windows: old runs read as spans", () => {
  assert.deepEqual(runSpan({ job: "capture", started_at: "2026-12-08T07:31:15Z", note: null }), { from: Date.parse("2026-12-07T07:31:15Z"), to: Date.parse("2026-12-08T07:31:15Z") });
  assert.deepEqual(runSpan({ job: "capture-catchup", started_at: "2026-12-08T07:07:34Z", note: "window 24-28h" }), { from: Date.parse("2026-12-07T03:07:34Z"), to: Date.parse("2026-12-07T07:07:34Z") });
  assert.equal(runSpan({ job: "capture", started_at: "2026-12-08T07:31:15Z", note: "dry-run" }), null);
  const s = { from: Date.parse("2026-12-08T07:31:15Z"), to: Date.parse("2026-12-08T18:19:00Z") };
  assert.deepEqual(runSpan({ job: "capture-catchup", started_at: "2026-12-08T18:19:05Z", note: spanNote(s) }), s);
});

await test("capture windows: Vercel always captures, the late fallback does not, no overlap and no hole", () => {
  const T = (iso: string) => Date.parse(iso);
  /* what the database holds on 8 December 2026 (the old schedule) */
  const covered: Span[] = [
    { from: T("2026-12-06T02:53:49Z"), to: T("2026-12-07T02:53:49Z") },
    { from: T("2026-12-07T03:07:34Z"), to: T("2026-12-07T07:07:34Z") },
    { from: T("2026-12-07T07:31:15Z"), to: T("2026-12-08T07:31:15Z") },
  ];
  const made: Window[] = [];
  /* one run: the plan, the current window, then catch-ups while the budget allows `catchupRoom` of them */
  const run = (at: string, fallback: boolean, catchupRoom = Infinity) => {
    const plan = planCapture(covered, T(at), fallback);
    const done = [...(plan.current ? [plan.current] : []), ...plan.catchups.slice(0, catchupRoom)];
    covered.push(...done); made.push(...done);
    return plan;
  };
  /* Vercel tonight: 10.8 h since the 07:31 capture, a catch-up window from its end */
  let p = run("2026-12-08T18:19:00Z", false);
  assert.equal(p.current?.kind, "catchup"); assert.equal(p.current?.from, T("2026-12-08T07:31:15Z")); assert.equal(p.catchups.length, 0);
  /* GitHub delivers the 21:13 fallback 10 h late: it captures nothing */
  p = run("2026-12-09T07:04:00Z", true);
  assert.ok(p.skip); assert.equal(p.current, null);
  /* Vercel a little earlier than yesterday (23.99 h): still the daily window, from yesterday's end */
  p = run("2026-12-09T18:18:30Z", false);
  assert.equal(p.current?.kind, "daily"); assert.equal(p.current?.from, T("2026-12-08T18:19:00Z"));
  p = run("2026-12-10T18:21:00Z", false);
  assert.equal(p.current?.kind, "daily");
  /* 11 December: Vercel's run fails; the fallback at 21:20 (27 h) takes the last 24 h and catches up the 3 h before */
  p = run("2026-12-11T21:20:00Z", true);
  assert.equal(p.skip, null); assert.equal(p.current?.kind, "daily"); assert.equal(p.catchups.length, 1);
  assert.equal(p.catchups[0].from, T("2026-12-10T18:21:00Z")); assert.equal(p.catchups[0].to, T("2026-12-10T21:20:00Z"));
  /* the next Vercel run: 21 h, a catch-up window; a manual run ten minutes later captures nothing */
  p = run("2026-12-12T18:19:00Z", false);
  assert.equal(p.current?.kind, "catchup");
  p = run("2026-12-12T18:29:00Z", false);
  assert.equal(p.current, null); assert.equal(p.catchups.length, 0);
  /* three days without any run; the budget allows one catch-up window, the rest waits for the next evening */
  p = run("2026-12-16T18:19:00Z", false, 1);
  assert.equal(p.current?.kind, "daily"); assert.equal(p.catchups.length, 3);
  assert.ok(p.catchups.every((w) => w.to - w.from <= 24 * H)); assert.ok(p.catchups[0].to > p.catchups[1].to, "newest first");
  p = run("2026-12-17T18:19:00Z", false);
  assert.equal(p.current?.kind, "daily"); assert.equal(p.catchups.length, 2);
  /* every window made: no two overlap, and together with the old ones they leave no hole since the new schedule */
  const sorted = [...made].sort((a, b) => a.from - b.from);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].from >= sorted[i - 1].to, `overlap at ${new Date(sorted[i].from).toISOString()}`);
  assert.ok(made.every((w) => w.from >= T("2026-12-08T07:31:15Z")), "no new window reaches into the old ones");
  assert.deepEqual(holes(covered, NEW_SCHEDULE_FROM, T("2026-12-17T18:19:00Z")), []);
  assert.equal(union(made).length, 1);
});

await test("capture windows: no capture yet, and the fallback when nothing was captured for days", () => {
  const now = Date.parse("2026-12-20T18:17:00Z");
  const first = planCapture([], now, false);
  assert.deepEqual(first.current, { kind: "daily", from: now - 24 * H, to: now });
  const old = planCapture([{ from: now - 80 * H, to: now - 56 * H }], now, true);
  assert.equal(old.skip, null); assert.equal(old.current?.kind, "daily");
  /* the 32 h after the old window, then the 64 h before it (6 days back), newest first */
  assert.deepEqual(old.catchups.map((w) => (w.to - w.from) / H), [24, 8, 24, 24, 16]);
});

await test("insight of the day: fixed order, a different one each day, none within 7 days, stored picks kept", () => {
  const all = [...INSIGHT_ORDER];
  /* 30 days with every candidate valid: consecutive days differ, no repeat within 7 days */
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 8 + i)).toISOString().slice(0, 10));
  const picks = planPicks(all, {}, days);
  days.forEach((d, i) => { for (let n = 1; n <= 7 && i - n >= 0; n++) assert.notEqual(picks[d], picks[days[i - n]]); });
  assert.equal(picks[days[0]], all[0]);
  assert.equal(picks[days[1]], all[1]);
  /* an invalid candidate is skipped, the order goes on after yesterday's */
  assert.equal(pickInsight(all.filter((id) => id !== "median-life"), { "2026-12-08": "first-hour" }, "2026-12-09"), "instant-graduation");
  /* with fewer valid than 8, the one shown longest ago */
  const few = ["never-alive", "first-hour"];
  assert.equal(pickInsight(few, { "2026-12-07": "first-hour", "2026-12-08": "never-alive" }, "2026-12-09"), "first-hour");
  /* a stored pick is never changed; insightFor uses it while it is valid, else the rule */
  assert.deepEqual(planPicks(all, { "2026-12-08": "chasing" }, ["2026-12-08"]), { "2026-12-08": "chasing" });
  const list = all.map((id) => ({ id }));
  assert.equal(insightFor(list, { "2026-12-08": "chasing" }, Date.parse("2026-12-08T12:00:00Z"))?.id, "chasing");
  assert.equal(insightFor(list.filter((x) => x.id !== "chasing"), { "2026-12-07": "gt-score", "2026-12-08": "chasing" }, Date.parse("2026-12-08T12:00:00Z"))?.id, "early-trading");
});

await test("token report: a token whose own pools traded in the last 24 h is never dead (TRUMP, 8 December 2026)", () => {
  const d = DEFINITIONS.strict;
  /* candles that end a day ago (an out-of-date read): the rolling rule alone says dead */
  const now = 1_765_220_000, minutes = Array.from({ length: 600 }, (_, i) => ({ t: now - 86_400 - i * 60, volume: 2_000 }));
  assert.equal(lifetime(minutes, now - 600 * 86_400, now, d).censored, false);
  /* TRUMP's main pool that day: $1.65M and 5,591 trades in 24 h */
  assert.equal(poolsShowMarket([{ volume24: 1_650_000, tx24: 5_591, volume6: 400_000 }], d), true);
  /* any of the top pools counts */
  assert.equal(poolsShowMarket([{ volume24: 100, tx24: 3, volume6: 0 }, { volume24: 725_000, tx24: 17_754, volume6: 90_000 }], d), true);
  /* below the bar, too few trades, or no trading in the last 6 h: no override */
  assert.equal(poolsShowMarket([{ volume24: 4_999, tx24: 500, volume6: 4_000 }], d), false);
  assert.equal(poolsShowMarket([{ volume24: 50_000, tx24: 24, volume6: 40_000 }], d), false);
  assert.equal(poolsShowMarket([{ volume24: 50_000, tx24: 900, volume6: 100 }], d), false);
  assert.equal(poolsShowMarket([{ volume24: 600, tx24: 12, volume6: 30 }], DEFINITIONS.default), true);
  assert.equal(dexName("raydium-clmm"), "Raydium CLMM");
  assert.equal(dexName("pump-fun"), "pump.fun");
  assert.equal(dexName("some-new-dex"), "Some New Dex");
});
test("token report: an age only when the launch is known (BONK, neet have no age; a fresh pump.fun token keeps it)", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  /* BONK, 8 December 2026: the oldest top pool is an Orca pool from 2023, not a launchpad's */
  const bonk = launchOf([{ address: "a", dex: "orca", createdAt: at("2026-05-01T00:00:04Z") }, { address: "b", dex: "orca", createdAt: at("2023-07-05T14:33:04Z") }], "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", null);
  assert.equal(bonk.known, false);
  assert.equal(bonk.pool.address, "b");
  /* neet: a graduated pump.fun mint without CoinGecko's graduation time; the PumpSwap pool's date (1 May 2026) is not used */
  const neet = launchOf([{ address: "s", dex: "pumpswap", createdAt: at("2026-05-01T00:01:39Z") }, { address: "m", dex: "meteora", createdAt: at("2025-05-01T14:06:00Z") }], "Ce2gx9KGXJ6C9Mp5b5x1sn9Mg87JwEbrQby4Zqo3pump", null);
  assert.equal(neet.known, false);
  assert.equal(neet.graduated, true);
  /* TIT: graduated with completed_at, measured from it on the migrated pool */
  const tit = launchOf([{ address: "p", dex: "pump-fun", createdAt: at("2026-12-02T17:47:44Z") }, { address: "s", dex: "pumpswap", createdAt: at("2026-12-02T17:58:18Z") }], "3kBoWjnbVrfHiPtj1D6GQk5ARKkPYkjAYCPnMXvipump", at("2026-12-02T17:58:18Z"), "s");
  assert.deepEqual([tit.known, tit.graduated, tit.pool.address, tit.at], [true, true, "s", at("2026-12-02T17:58:18Z")]);
  /* a fresh pump.fun token: its pump.fun pool is the launch */
  const fresh = launchOf([{ address: "p", dex: "pump-fun", createdAt: 100 }], "LEOpump", null);
  assert.deepEqual([fresh.known, fresh.graduated, fresh.at], [true, false, 100]);
});
test("token report v2: volume half-life, flow sums, top traders", () => {
  const now = 1_800_000_000, hour = Math.floor(now / 3600) * 3600;
  /* volume halving every 30 h exactly, over the last 72 complete hours: the fit gives 30 h back */
  const decay = Array.from({ length: 72 }, (_, k) => ({ t: hour - (72 - k) * 3600, v: 1000 * 2 ** (-k / 30) }));
  const hl = volumeHalfLife(decay, now);
  assert.equal(hl.kind, "halving");
  assert.ok(hl.kind === "halving" && Math.abs(hl.hours - 30) < 1e-6);
  /* the running hour is left out: a tiny partial last hour does not change the fit */
  assert.deepEqual(volumeHalfLife([...decay, { t: hour, v: 0.001 }], now), hl);
  /* rising volume: no half-life */
  assert.equal(volumeHalfLife(decay.map((p, k) => ({ t: p.t, v: 10 + k })), now).kind, "growing");
  /* fewer than 24 traded hours: none either way */
  assert.deepEqual(volumeHalfLife(decay.slice(-23), now).kind, "few");
  assert.equal(volumeHalfLife(decay.map((p, k) => ({ t: p.t, v: k < 50 ? 0 : p.v })), now).kind, "few");
  /* two pools summed by hour */
  assert.deepEqual(sumHourly([[[3600, 1, 1, 1, 1, 5]], [[3600, 2, 2, 2, 2, 7], [7200, 2, 2, 2, 2, 1]]]), [{ t: 3600, v: 12 }, { t: 7200, v: 1 }]);
  const flow = sumFlow([{ transactions: { h24: { buys: 676, sells: 1119, buyers: 53, sellers: 40 } } }, { transactions: { h24: { buys: 4, sells: 1, buyers: 2, sellers: 1 } } }]);
  assert.deepEqual(flow.h24, { buys: 680, sells: 1120, buyers: 55, sellers: 41 });
  assert.deepEqual(flow.m5, { buys: 0, sells: 0, buyers: 0, sellers: 0 });
  /* traders: one holding at a profit, one exited at a profit, one holding at a loss */
  const tr = tradersSummary([
    { address: "a", realized_pnl_usd: "100", unrealized_pnl_usd: "-20", token_balance: "50", total_buy_token_amount: "200" },
    { address: "b", realized_pnl_usd: "30", unrealized_pnl_usd: null, token_balance: null, total_buy_token_amount: "10" },
    { address: "c", realized_pnl_usd: "0", unrealized_pnl_usd: "-5", token_balance: "10", total_buy_token_amount: "10" },
  ]);
  assert.deepEqual([tr.n, tr.inProfit, tr.exited], [3, 2, 1]);
  assert.deepEqual(tr.rows.map((r) => r.holds), [0.25, 0, 1]);
});
await test("weekly: the last closed Monday–Sunday week (UTC) before the capture day", () => {
  const sec = (iso: string) => Date.parse(iso) / 1000;
  assert.equal(lastMonday(Date.parse("2026-12-12T18:30:00Z")), sec("2026-12-07T00:00:00Z")); // Saturday → week 30 Nov–6 Dec
  assert.equal(lastMonday(Date.parse("2026-12-13T23:59:00Z")), sec("2026-12-07T00:00:00Z")); // Sunday: its week is not closed
  assert.equal(lastMonday(Date.parse("2026-12-14T18:17:00Z")), sec("2026-12-14T00:00:00Z")); // Monday → week 7–13 Dec
});

await test("launchOf: a launchpad pool tied with its graduation pools is the launch (MUMU, 13 December 2026)", () => {
  const t = Date.parse("2026-12-11T12:23:50Z") / 1000;
  const mumu = launchOf([{ address: "damm", dex: "meteora-damm-v2", createdAt: t }, { address: "swap", dex: "pumpswap", createdAt: t }, { address: "dbc", dex: "meteora-dbc", createdAt: t }], "AWdksxBHP4Shwwm6VA6TuzLtYS1sGLwBofQAKdaPXZE1", t, "damm");
  assert.deepEqual([mumu.known, mumu.graduated, mumu.pool.address, mumu.at], [true, false, "dbc", t]);
  /* a launchpad pool far later than the oldest pool is a re-index date, not the launch */
  const old = launchOf([{ address: "r", dex: "raydium", createdAt: t - 86_400 }, { address: "d", dex: "meteora-dbc", createdAt: t }], "X", null);
  assert.deepEqual([old.known, old.pool.address], [false, "r"]);
});

await test("holderShares: within 0–100, no negative zero, adds up to 100", () => {
  assert.deepEqual(holderShares({ top_10: "100.0001", "11_20": "0.0", "21_40": null, rest: "-0.0001" }), [{ label: "Top 10", pct: 100 }]);
  const a = holderShares({ top_10: "60", "11_20": "10", "21_40": null, rest: "20" });
  assert.deepEqual(a.map((x) => [x.label, x.pct]), [["Top 10", 60], ["11–20", 10], ["Rest", 30]]);
  const b = holderShares({ top_10: "70", "11_20": "20", "21_40": "15", rest: "-5" });
  assert.ok(Math.abs(b.reduce((s, x) => s + x.pct, 0) - 100) < 1e-9 && b.every((x) => x.pct >= 0) && !b.some((x) => x.label === "Rest"));
  assert.deepEqual(holderShares(undefined), []);
});

console.log(`compute tests: ${passed} passed`);
