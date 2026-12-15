import assert from "node:assert/strict";
import { fate, remainingHalfLife, type FateCurve, type FateInput } from "./fate";

/** Tests of lib/core/fate.ts (Token report v3, 13 December 2026). Run by `npm run check` ("tests: fate"); kept beside the
 * module, not in scripts/check, because fate imports other lib/core modules without file extensions (the jobs' type
 * check needs them). No API calls. */
let passed = 0;
const test = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); passed += 1; } catch (error) { console.error(`FAIL ${name}`); throw error; }
};

/* a launchpad curve: 1,000 launched, 100 ever alive; KM survival halves from 1 h (S 0.08) by 3 h (S 0.04) */
const fc: FateCurve = {
  launchpad: "pump-fun", pools: 1000, everAlivePct: 10, everK: 100, everGraduated: 12,
  points: [{ hours: 0, survival: 0.1, atRisk: 100 }, { hours: 1, survival: 0.08, atRisk: 80 }, { hours: 2, survival: 0.05, atRisk: 50 }, { hours: 3, survival: 0.04, atRisk: 40 }, { hours: 4, survival: 0.035, atRisk: 35 }, { hours: 24, survival: 0.01, atRisk: 6 }],
  plain: { 1: [80, 1000], 2: [50, 990], 24: [6, 600], 48: [3, 500], 50: [3, 500], 168: [1, 300] },
  pairs: { 0: { 24: [6, 100] }, 1: { 25: [6, 70] } }, aliveByHour: { 0: 100, 1: 80, 2: 50, 3: 40, 24: 6 },
};
const fin = (o: Partial<FateInput> & { status: FateInput["status"] }): FateInput => ({
  launch: { known: true, launchpad: "pump-fun", createdAt: 0, ageHours: 1.5, oldestAt: 0 }, coinPage: false, graduation: null, curve: fc,
  allPlain: { 168: [4, 676] }, traits: [], traitsLaunchpad: "pump-fun",
  signals: { halfLife: { kind: "halving", hours: 5, points: 30, from: 0, to: 0 }, holders: [{ t: 0, n: 100 }, { t: 86_400, n: 120 }], flow24: { buys: 30, sells: 10, buyers: 20, sellers: 5 }, traders: { n: 50, exited: 41 } },
  graduates: { median: 2000, known: 40 }, afterGraduation: { measured: 200, reached: [{ multiple: 2, k: 48, n: 200 }, { multiple: 10, k: 3, n: 200 }] }, ...o,
});

await test("fate A: alive and young on its curve (day later, remaining half-life, signals)", () => {
  const f = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 1.5 } }));
  assert.equal(f.state, "ALIVE");
  if (!("view" in f) || f.view !== "curve") return assert.fail("not on the curve");
  assert.equal(f.gridHour, 1);
  const f0 = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 0.5 }, launch: { known: true, launchpad: "pump-fun", createdAt: 0, ageHours: 0.5, oldestAt: 0 } }));
  if ("view" in f0 && f0.view === "curve") assert.equal(f0.dayLater.text, "Of pump.fun tokens that had a real market, about 6 in 100 were still alive a day later."); else assert.fail(f0.state);
  assert.equal(f.dayLater.text, "Of pump.fun tokens still alive at 1 h, about 9 in 100 were still alive a day later.");
  assert.deepEqual([f.headline.big, f.headline.share], ["about 9 in 100", "$SYM is alive at 1.5 h. Of pump.fun tokens still alive at 1 h, about 9 in 100 were still alive a day later."]);
  /* the curve to draw: ever-alive base (0.1 → 100 in 100), only points with 5+ alive */
  assert.deepEqual(f.curve.map((p) => [p.hours, Math.round(p.pct * 100)]), [[0, 100], [1, 80], [2, 50], [3, 40], [4, 35], [24, 10]]);
  /* S(t)/S(1) = 0.625 at 2 h, 0.5 at 3 h: within 2 h of 1 h */
  assert.equal(f.halfLifeLeft.kind, "within");
  assert.equal(f.halfLifeLeft.text, "Half of them were dead within about 2 h more.");
  if (f.halfLifeLeft.kind === "within") { assert.equal(f.halfLifeLeft.after, 2); assert.ok(Math.abs(f.halfLifeLeft.approx - 2) < 1e-9); }
  assert.deepEqual([f.signals.volume?.direction, Math.round((f.signals.holders?.change ?? 0) * 100), f.signals.buySell24?.ratio, f.signals.tradersExited?.text], ["falling", 20, 3, "41 of 50"]);
});

await test("fate: remaining half-life not reached, and too few", () => {
  const short: FateCurve = { ...fc, points: fc.points.slice(0, 2) };
  const h = remainingHalfLife(short, 0.2);
  assert.equal(h.kind, "notReached");
  if (h.kind === "notReached") assert.equal(Math.round(h.stillAlive * 100), 80);
  assert.equal(remainingHalfLife(fc, 24.5).kind, "notReached"); // 24 h: 6 alive, none shown after
  assert.equal(remainingHalfLife(fc, 50).kind, "tooFew");
});

await test("fate B: dead, share of its launchpad dead by then (never alive counted as dead)", () => {
  const f = fate(fin({ status: { alive: false, everAlive: true, lifetimeHours: 2.4 } }));
  assert.equal(f.state, "DEAD");
  if (f.state !== "DEAD") return;
  assert.equal(f.atGridHour, 2);
  assert.deepEqual([f.deadByThen?.k, f.deadByThen?.n, f.deadByThen?.text], [940, 990, "95 in 100"]);
  assert.deepEqual([f.headline.big, f.headline.text], ["Died at 2.4 h", "95 in 100 pump.fun launches were dead by 2 h too."]);
  /* the weighted Kaplan–Meier share of all launches (15 December 2026): every point with 5+ alive, never rising */
  assert.deepEqual(f.curve.map((p) => [p.hours, p.pct]), [[0, 0.1], [1, 0.08], [2, 0.05], [3, 0.04], [4, 0.035], [24, 0.01]]);
  assert.ok(f.curve.every((p, i) => i === 0 || p.pct <= f.curve[i - 1].pct));
  /* at 7 days only 1 token alive: under the 5-alive rule, no share */
  assert.equal((fate(fin({ status: { alive: false, everAlive: true, lifetimeHours: 200 } })) as { deadByThen: unknown }).deadByThen, null);
});

await test("fate: under 24 h with no real market is 'No real market yet', with the launchpad's ever-alive share", () => {
  const y = fate(fin({ status: { alive: false, everAlive: false, lifetimeHours: 0 } }));
  assert.equal(y.state, "NO_MARKET_YET");
  if (y.state === "NO_MARKET_YET") assert.deepEqual([y.everAlive?.k, y.everAlive?.text, y.headline.big, Array.isArray(y.traits)], [100, "10 in 100", "10 in 100", true]);
});

await test("fate C: never alive, like k in 100 of its launchpad", () => {
  const f = fate(fin({ status: { alive: false, everAlive: false, lifetimeHours: 0 }, launch: { known: true, launchpad: "pump-fun", createdAt: 0, ageHours: 30, oldestAt: 0 } }));
  assert.equal(f.state, "NEVER_ALIVE");
  if (f.state === "NEVER_ALIVE") assert.deepEqual([f.neverAlive?.k, f.neverAlive?.text, f.headline.text], [900, "90 in 100", "Like 90 in 100 pump.fun launches in our sample."]);
  /* a launchpad we cannot place: no share, never "outside our curves" */
  const u = fate(fin({ status: { alive: false, everAlive: false, lifetimeHours: 0 }, launch: { known: false, launchpad: null, createdAt: 0, ageHours: 0, oldestAt: 0 } }));
  assert.equal(u.state, "NEVER_ALIVE");
  if (u.state === "NEVER_ALIVE") assert.equal(u.neverAlive, null);
});

await test("fate D: a graduate that is dead or never alive; an alive graduate is A", () => {
  const grad = { launchpad: "meteora-dbc", at: 3600, newPool: "damm", newPoolDex: "meteora-damm-v2", liquidity: 500 };
  const f = fate(fin({ status: { alive: false, everAlive: true, lifetimeHours: 5 }, graduation: grad, graduatedOf: { k: 349, n: 19_720, share: 0.018 } }));
  assert.equal(f.state, "GRADUATED");
  if (f.state !== "GRADUATED") return;
  assert.deepEqual([f.launchpad, f.liquidity.ratio, f.liquidity.median, f.afterGraduation?.doubled?.text, f.afterGraduation?.tenX?.text, f.graduatedShare?.text], ["meteora-dbc", 0.25, 2000, "24 in 100", "3 of 200", "about 2 in 100"]);
  assert.ok(Math.abs((f.hoursSinceGraduation ?? 0) - 0.5) < 1e-9);
  assert.equal(f.headline.text, "Of Meteora DBC graduates in our sample, 24 in 100 doubled from their first price on the new pool; 3 of 200 reached 10×.");
  /* the headline is its death after graduating (14 December 2026): lived 5 h from launch, graduated at 1 h */
  assert.deepEqual([f.headline.big, f.graduatedDay, f.diedAfterGraduation], ["Died 4.0 h after graduating", "1 Jan", 4]);
  /* too few graduates behind a median: none */
  const g = fate(fin({ status: { alive: false, everAlive: false, lifetimeHours: 0 }, graduates: { median: 10, known: 3 }, graduation: { launchpad: "bags-fm", at: null, newPool: null, newPoolDex: null, liquidity: 5 } }));
  if (g.state === "GRADUATED") assert.deepEqual([g.liquidity.median, g.liquidity.ratio], [null, null]); else assert.fail(g.state);
  /* alive graduate: A on its launchpad's curve from its launch age, with one line about graduates */
  const live = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 5 }, graduation: grad, launch: { known: true, launchpad: "meteora-dbc", createdAt: 0, ageHours: 1.5, oldestAt: 0, launchAgeHours: 1.5 } }));
  assert.equal(live.state, "ALIVE");
  if ("view" in live) assert.deepEqual([live.view, live.graduate?.line, live.graduate?.liquidity.ratio], ["curve", "Of Meteora DBC graduates, 24 in 100 doubled from their first price on the new pool.", 0.25]); else assert.fail("alive graduate without a view");
  /* an alive pump.fun graduate whose pump.fun pool is not listed: at least as old as its oldest top pool (a floor, "+") */
  const nolaunch = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 5 }, graduation: { ...grad, launchpad: "pump-fun", newPoolDex: "pumpswap" }, launch: { known: true, launchpad: "pumpswap", createdAt: 0, ageHours: 3, oldestAt: 0, launchAgeHours: null } }));
  if ("view" in nolaunch) assert.deepEqual([nolaunch.state, nolaunch.view, nolaunch.headline.big], ["ALIVE", "past", "Alive · 3+ h"]); else assert.fail(nolaunch.state);
});

await test("fate E, survivor: established needs 30 days and a coin page; past 7 days a survivor", () => {
  const old = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 300 }, launch: { known: true, launchpad: "pump-fun", createdAt: 0, ageHours: 300, oldestAt: 0 } }));
  assert.equal(old.state, "SURVIVOR");
  if ("view" in old && old.view === "past") assert.deepEqual([old.headline.big, old.headline.text, old.lived?.text], ["Survivor · 12.5 days", "Only 1 of 300 pump.fun launches in our sample lived 7 days, the end of our curves.", "1 of 300"]); else assert.fail(old.state);
  /* 50 h: past the curve's last shown hour (24 h), so A with the survivor look */
  const past = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 50 }, launch: { known: true, launchpad: "pump-fun", createdAt: 0, ageHours: 50, oldestAt: 0 } }));
  if ("view" in past && past.view === "past") assert.deepEqual([past.state, past.headline.text], ["ALIVE", "Only 3 of 500 pump.fun launches in our sample lived this long."]); else assert.fail(past.state);
  /* 40 days with a coin page: established; without: a survivor */
  const days40 = { known: true, launchpad: "pump-fun", createdAt: 0, ageHours: 960, oldestAt: 0 };
  assert.equal(fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 960 }, launch: days40, coinPage: true })).state, "ESTABLISHED");
  assert.equal(fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 960 }, launch: days40 })).state, "SURVIVOR");
  /* BONK-like: no launch to place, oldest top pool 600 days back (a floor), a coin page */
  const bonk = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 9 }, launch: { known: false, launchpad: null, createdAt: 600 * 86_400, ageHours: 0, oldestAt: 0 }, coinPage: true }));
  if (bonk.state === "ESTABLISHED") assert.deepEqual([bonk.headline.big, bonk.headline.text, bonk.ageHours, bonk.oldestDays, bonk.oldestPoolAt], ["Established token", "Our curves follow new launches. In our sample only 4 of 676 new tokens lived 7 days.", null, 600, 0]); else assert.fail(bonk.state);
  /* no launch to place, young: A without a curve */
  const young = fate(fin({ status: { alive: true, everAlive: true, lifetimeHours: 9 }, launch: { known: false, launchpad: null, createdAt: 86_400, ageHours: 0, oldestAt: 0 } }));
  if ("view" in young) assert.deepEqual([young.state, young.view, young.headline.big], ["ALIVE", "none", "Not from a launchpad we track"]); else assert.fail(young.state);
});

console.log(`fate tests: ${passed} passed`);
