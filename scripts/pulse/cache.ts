import { backing, bestOf, enoughAlive } from "../../lib/core/best.ts";
import { DEFINITIONS, type Definition } from "./definitions.ts";
import { openDb, type Store } from "./db.ts";
import { etfPanel } from "./etf-panel.ts";
import { graduationFacts, neverAlive, pumpConditional, wilson } from "./insights.ts";
import { lifetime } from "./lifetimes.ts";
import { DAY_LATER_HOURS, realMarketFrom, tradedMinutes } from "../../lib/core/survival-rules.ts";
import { chasing, chasingInputs, doublesAtGraduation } from "./chasing.ts";
import { graduationSecond, migratedPools } from "./graduation-second.ts";
import { fmtLiquidity, liquidityByLaunchpad, type GraduateLiquidity } from "../../lib/core/liquidity.ts";
import { chiSquare, degenComponents, funnel, heatmap, killZone, LAUNCH_PADS, LAUNCHPADS, launchCurve, load, lottery, themes, weightedCurves, type Pool } from "./workspace.ts";
import { isLaunch, launchWindows, weightedShare, windowKey } from "./weights.ts";
import { parseSpan } from "./windows.ts";

/**
 * The app's data: everything the pages show that comes from our own database, computed once a day after the curves
 * and written to workspace_cache (key → JSON). The app only reads it, so a page view costs one query and no
 * computation. Each payload carries computedAt and the sample sizes; nothing here is invented, and every sentence
 * the app shows is built from these numbers.
 *
 *   npx tsx scripts/pulse/cache.ts
 */

/** Days of daily capture needed before the Degen Index shows a number (Matej, 2 December 2026). */
export const DEGEN_MIN_DAYS = 14;

async function write(db: Store, key: string, payload: unknown) {
  await db.run(
    "INSERT INTO workspace_cache (key, payload, computed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET payload = excluded.payload, computed_at = excluded.computed_at",
    [key, JSON.stringify(payload), new Date().toISOString()]
  );
}

/**
 * The newest capture window (weights.ts), launches only: the one "today's sample" every page shows. A daily window or a
 * catch-up window, whichever was captured last (8 December 2026: a catch-up is sampled the same way, random pages of
 * its window, so it counts wherever a daily one does); only the rebuild of 23–30 November stays out (HEADLINE_KINDS).
 * hours: the window's length from its span (windowSpans: the pools' capture_window, or the run's note for an older
 * catch-up), 24 for an old daily window, null when not known. The spans are set once per cache run (spansNow).
 */
let spansNow = new Map<string, { from: string; to: string } | null>();
function latestWindow(pools: Pool[]) {
  const first = new Map<string, string>(), span = new Map<string, string>();
  for (const p of pools) {
    if (!isLaunch(p.launchpad)) continue;
    const c = first.get(p.window_key); if (!c || p.captured_at < c) first.set(p.window_key, p.captured_at);
    if (p.capture_window) span.set(p.window_key, p.capture_window);
  }
  const w = launchWindows(pools).filter((x) => x.kind === "daily" || x.kind === "catchup").sort((a, b) => (first.get(a.key) ?? "").localeCompare(first.get(b.key) ?? "")).at(-1);
  if (!w) return null;
  const x = parseSpan(span.get(w.key)), known = spansNow.get(w.key);
  const hours = x ? (x.to - x.from) / 3_600_000 : known ? (Date.parse(known.to) - Date.parse(known.from)) / 3_600_000 : w.kind === "daily" ? 24 : null;
  return { window: { ...w, capturedFrom: w.capturedFrom ?? first.get(w.key) ?? null }, cohort: pools.filter((p) => p.window_key === w.key && isLaunch(p.launchpad)), hours };
}

/**
 * The windows behind "Today's sample" (Overview, Market; 8 December 2026, Matej): every daily and catch-up window that
 * covers part of the last ~24 h, i.e. of the 24 h before the newest window's end, not only the newest one (a short
 * catch-up alone would be a small sample). Each window is taken whole; the text says how many hours they span.
 * Spans: the pools' capture_window, else windowSpans (spansNow), else an old daily window's 24 h before its capture.
 */
function recentWindows(pools: Pool[]) {
  const first = new Map<string, string>(), exact = new Map<string, string>();
  for (const p of pools) {
    if (!isLaunch(p.launchpad)) continue;
    const c = first.get(p.window_key); if (!c || p.captured_at < c) first.set(p.window_key, p.captured_at);
    if (p.capture_window) exact.set(p.window_key, p.capture_window);
  }
  const spanOf = (w: ReturnType<typeof launchWindows>[number]) => {
    const x = parseSpan(exact.get(w.key)); if (x) return x;
    const k = spansNow.get(w.key); if (k) return { from: Date.parse(k.from), to: Date.parse(k.to) };
    const at = w.capturedFrom ?? first.get(w.key);
    return w.kind === "daily" && at ? { from: Date.parse(at) - 86_400_000, to: Date.parse(at) } : null;
  };
  const all = launchWindows(pools).filter((w) => w.kind === "daily" || w.kind === "catchup").map((w) => ({ w, s: spanOf(w) })).filter((x) => x.s !== null) as Array<{ w: ReturnType<typeof launchWindows>[number]; s: { from: number; to: number } }>;
  if (!all.length) return null;
  const end = Math.max(...all.map((x) => x.s.to));
  const chosen = all.filter((x) => x.s.to > end - 86_400_000);
  const from = Math.min(...chosen.map((x) => x.s.from));
  const keys = new Set(chosen.map((x) => x.w.key));
  return {
    keys: [...keys], end: new Date(end).toISOString(), hours: (end - from) / 3_600_000,
    launches: chosen.reduce((s, x) => s + x.w.launches, 0),
    cohort: pools.filter((p) => keys.has(p.window_key) && isLaunch(p.launchpad)),
  };
}

function latestCohort(pools: Pool[], definition: Definition) {
  const latest = recentWindows(pools);
  if (!latest) return null;
  const eligible = latest.cohort.filter((p) => p.observedAt - p.createdAt >= 3_600);
  const lives = eligible.map((p) => ({ l: lifetime(p.minutes, p.createdAt, p.observedAt, definition), w: p.w }));
  const alive = weightedShare(lives.map(({ l, w }) => ({ x: l.hours > 1, w })));
  /* Overview "Today's sample" (4 December 2026): the same tokens at their last read, in three parts that add up to
   * 100 %: never had a real market, had one and died, still alive. Weighted by launches; "still alive" is a share of
   * tokens alive at their age, so it is shown only with MIN_ALIVE of them (lib/core/best.ts). */
  const part = (test: (l: (typeof lives)[number]["l"]) => boolean) => { const s = weightedShare(lives.map(({ l, w }) => ({ x: test(l), w }))); return { k: s.k, n: s.n, pct: s.n ? s.pct : null }; };
  const stillAlive = part((l) => l.censored);
  return {
    window: latest.keys.join(" + "), windows: latest.keys, windowEnd: latest.end, windowHours: latest.hours, sampled: latest.cohort.length, eligible1h: eligible.length, alive1h: alive.k,
    /* weighted by launches per launchpad; null under MIN_ALIVE tokens alive at 1 h (lib/core/best.ts) */
    alive1hPct: enoughAlive(alive.k) ? alive.pct : null, launchesPerDay: latest.launches,
    today: { never: part((l) => !l.everAlive), died: part((l) => l.everAlive && !l.censored), alive: { ...stillAlive, pct: enoughAlive(stillAlive.k) ? stillAlive.pct : null } },
  };
}

/** Insight candidates, each a sentence made of computed numbers; the app shows one a day (rotation by date). */
function insights(pools: Pool[], definition: Definition, grad: Awaited<ReturnType<typeof graduationFacts>>, liquidity: GraduateLiquidity[]) {
  const out: Array<{ id: string; highlight: string; text: string; note: string; link: string }> = [];
  const pump = neverAlive(pools, definition).find((r) => r.launchpad === "pump-fun");
  if (pump) out.push({ id: "never-alive", highlight: `${Math.round(pump.pct)}%`, text: "of new pump.fun tokens never trade a real day", note: `${definition.name} definition, sample n=${pump.pools}`, link: "/survival" });
  /* New launches only (no PumpSwap), weighted by launches */
  const kz = killZone(pools, definition, LAUNCH_PADS);
  const c1 = kz.conditional24h.find((c) => c.x === 1);
  /* the conditional share itself; the "× likelier" multiplier is 1 ÷ alive at 1 h by construction, so not a headline */
  /* null (left out) under MIN_ALIVE tokens alive at 24 h, as on Survival */
  if (c1 && c1.p24GivenX !== null && kz.p24 !== null) out.push({ id: "first-hour", highlight: `${(c1.p24GivenX * 100).toFixed(1)}%`, text: "of new tokens still alive at 1 h are alive at 24 h", note: `against ${(kz.p24 * 100).toFixed(1)}% of all new tokens from launch, ${definition.name}, weighted by launches, ${c1.atRiskAtX} alive at 1 h of n=${kz.pools} sampled`, link: "/survival" });
  const median = kz.deathQuartilesAmongAlive[1];
  if (median !== null) out.push({ id: "median-life", highlight: median < 1 ? `${Math.round(median * 60)} min` : `${median.toFixed(1)} h`, text: "is the median lifetime of a new token that ever had a real market (Kaplan–Meier: tokens still alive count as alive)", note: `${definition.name} definition, weighted by launches, ${kz.everAlive} ever alive of n=${kz.pools} sampled`, link: "/survival" });
  const dbc = grad.find((g) => g.launchpad === "meteora-dbc");
  if (dbc && dbc.graduated) out.push({ id: "instant-graduation", highlight: `${Math.round(dbc.within60min.pct)}%`, text: "of Meteora DBC graduations happen within an hour of launch, and the new pool is left almost empty", note: (() => { const q = liquidityByLaunchpad(liquidity)["meteora-dbc"]; return q && q.median !== null ? `median liquidity after ${fmtLiquidity(q.median)} (n=${q.known} with a known liquidity), sample n=${dbc.graduated}` : `sample n=${dbc.graduated}`; })(), link: "/launchpads" });
  return out;
}

/** Read at most TRAITS_MAX_AGE_HOURS after launch: the traits' base (Odds), whatever the capture window. */
export const TRAITS_MAX_AGE_HOURS = 24;
const nearBirth = (p: Pool) => p.age_hours_at_capture !== null && Number(p.age_hours_at_capture) <= TRAITS_MAX_AGE_HOURS;

/** First capture that stored socials from Token Info (the card says "collecting since"). */
const SOCIALS_SINCE = "7 Dec";

/**
 * Launch traits against survival, from Token Info read at capture (daily capture and catch-ups, 8 December 2026; the
 * rebuild of 23–30 November read days later would see survivors' later state, so it stays out). Outcome: ever alive by the definition, and (6 December 2026) alive at 24 h (every
 * token here was read at least 24 h after launch, so its state at 24 h is known). Bands are fixed in advance; the page
 * compares the best and worst band by the rule in lib/core/odds.ts (TRAIT_RULE) and says that traits correlate, not cause.
 */
function traits(pools: Pool[], definition: Definition, launchpads: string[]) {
  /* any capture window (load() leaves the rebuild out), but only tokens whose Token Info was read at most 24 h after launch
   * (8 December 2026, Matej: "traits read near birth"; an older catch-up read some at 24–48 h) */
  const base = pools.filter((p) => launchpads.includes(p.launchpad) && p.info_status === 200 && nearBirth(p) && p.observedAt - p.createdAt >= 86_400);
  const lives = new Map(base.map((p) => [p.address, lifetime(p.minutes, p.createdAt, p.observedAt, definition)]));
  const ever = (p: Pool) => !!lives.get(p.address)?.everAlive;
  /* alive at 24 h: had a real market past 24 h, or still alive when read at 24 h or later */
  const at24 = (p: Pool) => { const l = lives.get(p.address)!; return l.everAlive && (l.hours > 24 || (l.censored && l.hours >= 24)); };
  /* several launchpads: weighted by launches (weights.ts); k and n stay pool counts */
  const weighted = launchpads.length > 1;
  const band = (label: string, test: (p: Pool) => boolean) => {
    const g = base.filter(test);
    const share = weightedShare(g.map((p) => ({ x: ever(p), w: weighted ? p.w : 1 })));
    const s24 = weightedShare(g.map((p) => ({ x: at24(p), w: weighted ? p.w : 1 })));
    return { label, k: share.k, n: share.n, pct: share.pct, low: share.low, high: share.high, k24: s24.k, pct24: s24.pct, low24: s24.low, high24: s24.high };
  };
  const num = (v: number | null) => (v === null || v === undefined ? null : Number(v));
  const inRange = (v: number | null, lo: number, hi: number) => v !== null && v >= lo && v < hi;
  return {
    launchpads, weighted,
    eligible: base.length,
    overall: band("all", () => true),
    /* the 2×2 grid on /odds, in this order (Matej, 7 December 2026) */
    traits: [
      { id: "gt", label: "GT Score at launch", bands: [band("Under 40", (p) => inRange(num(p.gt_score), -1, 40)), band("40–70", (p) => inRange(num(p.gt_score), 40, 70)), band("70 or higher", (p) => inRange(num(p.gt_score), 70, 1e9))] },
      { id: "dev", label: "Developer wallet share", bands: [band("0%", (p) => p.has_developer === 1 && num(p.dev_holding_pct) === 0), band("0–5%", (p) => inRange(num(p.dev_holding_pct), 1e-9, 5.0001)), band("Over 5%", (p) => inRange(num(p.dev_holding_pct), 5.0001, 1e9))] },
      early(pools, definition, launchpads),
      /* Socials at launch (Matej, 7 December 2026): stored from the capture of 7 December on, never filled in for earlier
       * tokens (Token Info read today is not the state at launch). Top-10 holder share left the card the same day: on a
       * bonding curve almost every token sits above 90%, so it cannot separate survivors (Q&A on /odds). */
      { id: "socials", label: "Socials at launch", fixed: "ever" as const, since: SOCIALS_SINCE, bands: [band("Has X or website", (p) => p.socials === "xweb"), band("No socials", (p) => p.socials === "none")] },
    ],
  };
}

/**
 * Early trading (Matej, 7 December 2026): minutes with a trade among the first 15 after launch, against "alive a day
 * later" (a real trade at 25 h or later: its 24 h window starts after the first hour, so the first 15 minutes are not in
 * it and the link is not mechanical). Its own base: daily capture and catch-ups, read at least 25 h after launch (no Token Info
 * needed). The outcome is fixed (the Ever alive / Alive 24 h switch does not apply); k/pct and k24/pct24 carry the same
 * numbers so the shared bar code reads them either way.
 */
function early(pools: Pool[], definition: Definition, launchpads: string[]) {
  const base = pools.filter((p) => launchpads.includes(p.launchpad) && nearBirth(p) && p.observedAt - p.createdAt >= DAY_LATER_HOURS * 3_600);
  const weighted = launchpads.length > 1;
  const hit = new Map(base.map((p) => [p.address, realMarketFrom(p.minutes, p.createdAt, DAY_LATER_HOURS, definition)]));
  const traded = new Map(base.map((p) => [p.address, tradedMinutes(p.minutes, p.createdAt)]));
  const band = (label: string, lo: number, hi: number) => {
    const g = label === "all" ? base : base.filter((p) => traded.get(p.address)! >= lo && traded.get(p.address)! <= hi);
    const s = weightedShare(g.map((p) => ({ x: hit.get(p.address)!, w: weighted ? p.w : 1 })));
    return { label, k: s.k, n: s.n, pct: s.pct, low: s.low, high: s.high, k24: s.k, pct24: s.pct, low24: s.low, high24: s.high };
  };
  return { id: "early", label: "Early trading", fixed: "day" as const, eligible: base.length, overall: band("all", 0, 15), bands: [band("0–2 min", 0, 2), band("3–9 min", 3, 9), band("10–15 min", 10, 15)] };
}

/** Launch hour (UTC): share ever alive per hour, and a chi-square test of "the same in every hour". */
function launchHour(pools: Pool[], definition: Definition, launchpads: string[]) {
  const map = heatmap(pools, definition, launchpads);
  const hours = map.byHour.map((h) => ({ hour: h.hour, n: h.n ?? 0, k: h.ever ?? 0 }));
  const blocks = map.byBlock.map((b) => ({ block: b.block, n: b.n ?? 0, k: b.ever ?? 0 }));
  return { launchpads, pools: map.pools, hours, blocks, byHour: chiSquare(hours), byBlock: chiSquare(blocks) };
}

/** Highlights from our own sample (no claims we do not measure; daily capture and catch-ups only, as every number): the longest-living sampled token still alive, the
 * launchpad with the best 1 h survival in the latest daily sample (n >= 20), and the fastest death among tokens of
 * that sample that ever had a real market. */
async function highlights(db: Store, all: Pool[], definition: Definition) {
  /* New launches only: a PumpSwap pool's clock starts at graduation, so it is not a launch story */
  const pools = all.filter((p) => isLaunch(p.launchpad));
  const latest = latestWindow(all);
  const rows = await db.all<{ address: string; token_address: string; token_image: string | null }>("SELECT address, token_address, token_image FROM pools");
  const tokens = new Map(rows.map((r) => [r.address, r.token_address]));
  /* logos stored at capture (Token Info image_url, 5 December 2026); none before that: the page draws the initial */
  const images = new Map(rows.map((r) => [r.address, r.token_image ?? null]));
  const life = new Map(pools.map((p) => [p.address, lifetime(p.minutes, p.createdAt, p.observedAt, definition)]));
  /* graduated: a pump.fun launch whose curve completed (its clock still runs from launch here; Overview says "pump.fun (graduated)") */
  const describe = (p: Pool) => ({ address: tokens.get(p.address) ?? null, symbol: (p.name ?? "").split(" / ")[0], launchpad: p.launchpad, createdAt: p.created_at, hours: life.get(p.address)!.hours, alive: life.get(p.address)!.censored, image: images.get(p.address) ?? null, graduated: p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address) });
  const alive = pools.filter((p) => life.get(p.address)!.censored).sort((a, b) => life.get(b.address)!.hours - life.get(a.address)!.hours);
  const cohort = (latest?.cohort ?? []).filter((p) => p.observedAt - p.createdAt >= 3_600);
  const byLp = [...new Set(cohort.map((p) => p.launchpad))].map((launchpad) => {
    const g = cohort.filter((p) => p.launchpad === launchpad);
    const k = g.filter((p) => life.get(p.address)!.hours > 1).length;
    return { launchpad, n: g.length, k, ...wilson(k, g.length) };
  }).sort((a, b) => b.pct - a.pct);
  /* named only under the best-launchpad rule (lib/core/best.ts); the latest daily sample is one window by design */
  const { best, reason: bestWhy } = bestOf(byLp, (x) => x.pct, (x) => ({ alive: x.k, known: x.n, topWindowShare: null }));
  const deaths = cohort.filter((p) => life.get(p.address)!.everAlive && !life.get(p.address)!.censored).sort((a, b) => life.get(a.address)!.hours - life.get(b.address)!.hours);
  /* Measurement floor (3 December 2026): trades are counted as traded minutes, so a token needs minTrades traded
   * minutes before it can count as alive, and no death before about minTrades minutes after launch is visible (faster
   * deaths count as never alive). The page shows the floor and how many deaths sit within 5 min of it. */
  const floorMinutes = definition.minTrades;
  const deathsAtFloor = deaths.filter((p) => life.get(p.address)!.hours * 60 < floorMinutes + 5).length;
  return {
    floorMinutes, deathsAtFloor,
    cohortSize: cohort.length, windowEnd: latest?.window.capturedFrom ?? null, windowHours: latest?.hours ?? null,
    longest: alive[0] ? describe(alive[0]) : null, stillAlive: alive.length, sampled: pools.length,
    launchpadOfDay: best, launchpadOfDayWhy: bestWhy, launchpadRanking: byLp,
    fastestDeath: deaths[0] ? describe(deaths[0]) : null, deathsInCohort: deaths.length,
    /* Overview "Today's lifespans": the three longest still alive (every daily capture) and the three fastest deaths
     * of the latest daily sample, each with the measurement floor beside it */
    longestList: alive.slice(0, 3).map(describe), fastestList: deaths.slice(0, 3).map(describe),
  };
}

/**
 * From–to of each capture window (7 December 2026, Highlights "Daily memecoin launches"): a bar is dated by the middle of
 * its window and normalised to 24 h, so a daily run GitHub delivered late (4 December's at 01:00 UTC on the 5th) sits on
 * the day it mostly covers. Daily: the 24 h before the window's first capture. Catch-up: the run's "window A-Bh" note,
 * hours before the run started. Backfill: the run's 24 h block whose middle falls on the window's day. From 8 December
 * 2026 every daily and catch-up window carries its exact span (capture_window, windows.ts). Null when the run
 * is not found (the page then uses the window's day and 24 h).
 */
export async function windowSpans(db: Store, pools: Pool[], windows: ReturnType<typeof launchWindows>) {
  const H = 3_600_000;
  const runs = await db.all<{ job: string; started_at: string; finished_at: string | null; note: string | null }>("SELECT job, started_at, finished_at, note FROM runs WHERE job IN ('capture-catchup', 'capture-backfill') ORDER BY started_at");
  const firstAt = new Map<string, string>();
  /* windows captured from 8 December 2026 carry their exact span (windows.ts) */
  const exact = new Map<string, string>();
  for (const p of pools) {
    const k = windowKey(p); const c = firstAt.get(k); if (!c || p.captured_at < c) firstAt.set(k, p.captured_at);
    if (p.capture_window) exact.set(k, p.capture_window);
  }
  const spans = new Map<string, { from: string; to: string } | null>();
  for (const w of windows) {
    const x = parseSpan(exact.get(w.key));
    if (x) { spans.set(w.key, { from: new Date(x.from).toISOString(), to: new Date(x.to).toISOString() }); continue; }
    if (w.kind === "daily") {
      spans.set(w.key, w.capturedFrom ? { from: new Date(Date.parse(w.capturedFrom) - 24 * H).toISOString(), to: w.capturedFrom } : null);
      continue;
    }
    const at = firstAt.get(w.key);
    const run = at ? [...runs].reverse().find((r) => r.job === `capture-${w.kind}` && r.started_at <= at) : undefined;
    const m = /window (\d+)-(\d+)h/.exec(run?.note ?? "");
    const blocks: Array<[number, number]> = w.kind === "backfill" ? [1, 2, 3, 4, 5, 6, 7].map((d) => [24 * d, 24 * (d + 1)]) : m ? [[Number(m[1]), Number(m[2])]] : [];
    const S = run ? Date.parse(run.started_at) : NaN;
    const b = blocks.find(([lo, hi]) => new Date(S - ((lo + hi) / 2) * H).toISOString().slice(0, 10) === w.day) ?? (w.kind === "catchup" ? blocks[0] : undefined);
    spans.set(w.key, run && b ? { from: new Date(S - b[1] * H).toISOString(), to: new Date(S - b[0] * H).toISOString() } : null);
  }
  return spans;
}

/** League table by launchpad and the liquidity of each graduate's new pool (latest snapshot, else read at lookup). */
/** Every graduate's new-pool liquidity (latest snapshot, else the read at lookup; null when never read). One source for
 * Launchpads (Graduation theater) and Odds (lib/core/liquidity.ts). */
async function graduateLiquidity(db: Store): Promise<GraduateLiquidity[]> {
  const grads = await db.all<{ address: string; launchpad: string; reserve_usd: number | null; migrated_dex: string | null }>(
    "SELECT g.address, p.launchpad, g.reserve_usd, g.migrated_dex FROM graduations g JOIN pools p ON p.address = g.address WHERE p.launchpad != 'pumpswap' AND p.capture_kind != 'backfill'"
  );
  const latest = new Map<string, number>();
  for (const r of await db.all<{ address: string; reserve_usd: number | null }>("SELECT address, reserve_usd FROM snapshots WHERE source_pool IS NOT NULL AND source_pool != address AND missing = 0 ORDER BY day")) if (r.reserve_usd !== null) latest.set(r.address, Number(r.reserve_usd));
  return grads.map((g) => ({ launchpad: g.launchpad, dex: g.migrated_dex, reserve: latest.get(g.address) ?? (g.reserve_usd === null ? null : Number(g.reserve_usd)) }));
}

async function league(db: Store, pools: Pool[], definition: Definition, liquidity: GraduateLiquidity[]) {
  const f = funnel(pools, definition);
  const curves = weightedCurves(pools, definition);
  const rows = f.map((r) => {
    const c = curves.find((x) => x.launchpad === r.launchpad);
    return { ...r, medianAliveHours: c?.medianAliveHours ?? null, everAlivePct: c?.everAlivePct ?? 0 };
  });
  const dots = liquidity.filter((d) => d.reserve !== null);
  return { rows, dots };
}

/**
 * Hours of [from, to) (seconds) that the daily capture covered (5 December 2026): a daily capture samples the 24 h before
 * it starts (its earliest captured_at), a catch-up the span of its pools' creation times. Overlaps count once. The
 * Weekly report shows the whole days: "1 of 7 days captured".
 */
export function coveredHours(pools: Pool[], from: number, to: number) {
  const spans: Array<[number, number]> = [];
  /* windows captured from 8 December 2026 carry their exact span (windows.ts) */
  const exact = new Set<string>();
  for (const p of pools) {
    const x = parseSpan(p.capture_window);
    if (x && !exact.has(p.capture_window!)) { exact.add(p.capture_window!); spans.push([x.from / 1000, x.to / 1000]); }
  }
  for (const w of launchWindows(pools)) {
    if (w.kind === "daily" && w.capturedFrom && !pools.some((p) => p.window_key === w.key && p.capture_window)) { const end = Date.parse(w.capturedFrom) / 1000; spans.push([end - 86_400, end]); }
  }
  const catchup = new Map<string, [number, number]>();
  for (const p of pools.filter((x) => x.capture_kind === "catchup" && !x.capture_window)) { const s = catchup.get(p.cohort_day) ?? [Infinity, -Infinity]; catchup.set(p.cohort_day, [Math.min(s[0], p.createdAt), Math.max(s[1], p.createdAt)]); }
  spans.push(...catchup.values());
  const clipped = spans.map(([a, b]) => [Math.max(a, from), Math.min(b, to)] as [number, number]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0, end = -Infinity;
  for (const [a, b] of clipped) { if (b <= end) continue; total += b - Math.max(a, end); end = b; }
  return total / 3600;
}

/**
 * Survival page, 5 December 2026. The funnel of all new launches (PumpSwap out), weighted by launches: launched, ever
 * traded, ever alive, alive at 1 h, 6 h, 24 h, 3 d, 7 d (6 h and 3 d from 6 December 2026; Kaplan–Meier points, each only with MIN_ALIVE alive); k = tokens.
 * Graduation is not a stage (a note on the page).
 */
function funnelAll(pools: Pool[], definition: Definition) {
  const g = pools.filter((p) => isLaunch(p.launchpad));
  const lives = g.map((p) => ({ ...lifetime(p.minutes, p.createdAt, p.observedAt, definition), w: p.w }));
  const curve = launchCurve(pools, definition);
  const traded = weightedShare(g.map((p) => ({ x: p.minutes.length > 0, w: p.w })));
  const ever = weightedShare(lives.map((l) => ({ x: l.everAlive, w: l.w })));
  const point = (h: number) => { const p = curve.points.find((x) => x.hours === h); return { k: curve.aliveByHour[h] ?? 0, pct: p ? p.survival * 100 : null }; };
  return { launched: g.length, stages: [
    { id: "traded", label: "Ever traded", k: traded.k, pct: traded.pct },
    { id: "ever", label: "Ever alive", k: ever.k, pct: ever.pct },
    { id: "h1", label: "Alive 1 h", ...point(1) },
    { id: "h6", label: "Alive 6 h", ...point(6) },
    { id: "h24", label: "Alive 24 h", ...point(24) },
    { id: "d3", label: "Alive 3 d", ...point(72) },
    { id: "d7", label: "Alive 7 d", ...point(168) },
  ] };
}

/** One week of the sample (tokens launched in [from, to)), for the Weekly report. Week-over-week only makes sense
 * when both weeks come from the daily capture: `daily` says which share of the week's tokens did. */
function week(pools: Pool[], definition: Definition, from: number, to: number, graduatedAt: Map<string, number>) {
  /* New launches only, weighted by launches; the same rules as Survival */
  const g = pools.filter((p) => isLaunch(p.launchpad) && p.createdAt >= from && p.createdAt < to);
  const lives = new Map(g.map((p) => [p.address, lifetime(p.minutes, p.createdAt, p.observedAt, definition)]));
  const curve = launchCurve(g, definition);
  const kz = killZone(g, definition, LAUNCH_PADS);
  const ever = weightedShare(g.map((p) => ({ x: lives.get(p.address)!.everAlive, w: p.w })));
  const e1 = g.filter((p) => p.observedAt - p.createdAt >= 3_600);
  const alive1h = weightedShare(e1.map((p) => ({ x: lives.get(p.address)!.hours > 1, w: p.w })));
  const byLp = [...new Set(g.map((p) => p.launchpad))].map((launchpad) => {
    const x = g.filter((p) => p.launchpad === launchpad);
    const k = x.filter((p) => lives.get(p.address)!.everAlive).length;
    /* the share is a plain count (k of n), so each token weighs 1 in the window check too */
    const b = backing(x.map((p) => ({ alive: lives.get(p.address)!.everAlive, known: true, w: 1, window: p.window_key })));
    return { launchpad, n: x.length, k, ...wilson(k, x.length), backing: b };
  }).sort((a, b) => b.pct - a.pct);
  /* named only under the best-launchpad rule (lib/core/best.ts) */
  const { best, reason: bestWhy } = bestOf(byLp, (x) => x.pct, (x) => x.backing);
  const lot = lottery(g, LAUNCH_PADS, graduatedAt);
  return {
    from: new Date(from * 1000).toISOString(), to: new Date(to * 1000).toISOString(),
    /* the days of the week the daily capture covered (whole days of covered hours) */
    capturedHours: coveredHours(pools, from, to), capturedDays: Math.floor(coveredHours(pools, from, to) / 24 + 1e-9),
    sampled: g.length, daily: g.length ? g.filter((p) => p.capture_kind === "daily").length / g.length : 0,
    everAlive: { k: ever.k, n: ever.n, pct: ever.pct, low: ever.low, high: ever.high },
    /* shown: at least MIN_ALIVE tokens alive at 1 h (lib/core/best.ts) */
    alive1h: { k: alive1h.k, n: alive1h.n, pct: alive1h.pct, low: alive1h.low, high: alive1h.high, shown: enoughAlive(alive1h.k) },
    /* median lifetime among ever alive (weighted Kaplan–Meier), as on Survival */
    medianLifeHours: curve.medianAliveHours, deaths: kz.deathsObserved,
    bestLaunchpad: best, bestWhy, launchpads: byLp,
    lottery: { measured: lot.measured, reached: lot.reached },
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/cache.ts")) {
  const db = await openDb();
  const pools = await load(db);
  const chase = await chasingInputs(db);
  const liquidity = await graduateLiquidity(db);
  const grad = await graduationFacts(db, pools);
  const computedAt = new Date().toISOString();
  const dailyDays = new Set(pools.filter((p) => p.capture_kind === "daily").map((p) => p.cohort_day)).size;
  /* each window's from–to (the latest sample's length on Overview and Market) */
  spansNow = await windowSpans(db, pools, launchWindows(pools));

  for (const definition of Object.values(DEFINITIONS)) {
    const def = definition.name;
    await write(db, `overview:${def}`, {
      computedAt, definition: def,
      cohort: latestCohort(pools, definition),
      insights: insights(pools, definition, grad, liquidity),
    });
    await write(db, `survival:${def}`, {
      computedAt, definition: def, pools: pools.length,
      curves: weightedCurves(pools, definition),
      /* All launchpads except PumpSwap (graduated tokens), weighted by launches indexed per launchpad and window */
      all: launchCurve(pools, definition), launches: pools.filter((p) => isLaunch(p.launchpad)).length,
      days: { first: pools.reduce((m, p) => (p.created_at < m ? p.created_at : m), "9999"), last: pools.reduce((m, p) => (p.created_at > m ? p.created_at : m), "") },
      funnel: funnel(pools, definition),
      killZone: { all: killZone(pools, definition, LAUNCH_PADS), pumpFun: killZone(pools, definition, ["pump-fun"]) },
      neverAlive: neverAlive(pools, definition),
      funnelAll: funnelAll(pools, definition),
      pump: pumpConditional(pools, definition),
    });
    await write(db, `odds:${def}`, {
      computedAt, definition: def,
      /* launchpads only: the PumpSwap sample is not shown (weightedCurves, 7 December 2026); "after graduation" rows come from graduations */
      lottery: [LAUNCH_PADS, ...LAUNCH_PADS.map((l) => [l])].map((l) => lottery(pools, l, chase.graduatedAt)),
      /* median liquidity of the new pools after graduation, per launchpad (the ladder's "i": peaks there can rarely be sold) */
      newPoolLiquidity: liquidityByLaunchpad(liquidity),
      /* pump.fun alone first (largest n, one launchpad's holders); all launches weighted second */
      traits: traits(pools, definition, ["pump-fun"]), traitsLaunches: traits(pools, definition, LAUNCH_PADS),
      /* pump.fun only: a pooled mix of launchpads would differ by hour just because the mix does (3 December 2026) */
      launchHour: [launchHour(pools, definition, ["pump-fun"])],
      /* definition-independent (prices only): the same in both payloads */
      chasing: chasing(pools, chase, ["pump-fun"]), chasingLaunches: chasing(pools, chase, LAUNCH_PADS),
      doublesAtGraduation: [LAUNCH_PADS, ...LAUNCH_PADS.map((l) => [l])].map((l) => doublesAtGraduation(pools, chase, l)),
    });
    await write(db, `degen:${def}`, {
      computedAt, definition: def, dailyDays, minDays: DEGEN_MIN_DAYS,
      windows: degenComponents(pools, definition).filter((w) => w.window.startsWith("daily|")),
    });
  }
  await write(db, "launchpads", { computedAt, graduation: grad, graduationSecond: graduationSecond(pools, chase.graduatedAt, await migratedPools(db), liquidity) });
  for (const definition of Object.values(DEFINITIONS)) {
    await write(db, `highlights:${definition.name}`, { computedAt, definition: definition.name, ...(await highlights(db, pools, definition)) });
    await write(db, `league:${definition.name}`, { computedAt, definition: definition.name, ...(await league(db, pools, definition, liquidity)), pump: pumpConditional(pools, definition) });
  }
  /* Weekly report: the 7 closed UTC days before the day of the latest daily capture, and the 7 before those. The page
   * reads the market at the same end (00:00 UTC of that day), so every number in the report ends on the same day. */
  {
    const w = latestWindow(pools)?.window;
    const ref = w?.capturedFrom ? Date.parse(w.capturedFrom) : Date.now();
    const end = Math.floor(ref / 86_400_000) * 86_400;
    for (const definition of Object.values(DEFINITIONS)) {
      await write(db, `weekly:${definition.name}`, { computedAt, definition: definition.name, current: week(pools, definition, end - 7 * 86_400, end, chase.graduatedAt), previous: week(pools, definition, end - 14 * 86_400, end - 7 * 86_400, chase.graduatedAt) });
    }
  }
  /* Launches indexed per capture window (launchpads only, no PumpSwap): Overview, League table and SOL ETF read these */
  {
    const windows = launchWindows(pools), spans = await windowSpans(db, pools, windows);
    await write(db, "launches", { computedAt, windows: windows.map((w) => ({ window: w.key, kind: w.kind, day: w.day, capturedFrom: w.capturedFrom, ...(spans.get(w.key) ?? {}), launches: w.launches, sampled: w.sampled, byLaunchpad: w.byLaunchpad })) });
  }
  await write(db, "themes", { computedAt, ...themes(pools, DEFINITIONS.default) });
  await write(db, "etf", { computedAt, ...(await etfPanel(db)) });
  const keys = await db.all<{ key: string; computed_at: string }>("SELECT key, computed_at FROM workspace_cache ORDER BY key");
  console.log(`cache: ${keys.length} keys (${keys.map((k) => k.key).join(", ")}); daily capture days ${dailyDays}`);
  await db.close();
}

export { wilson };
