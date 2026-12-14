import { mkdirSync, writeFileSync } from "node:fs";
import { pairTargets } from "../../lib/core/outlook.ts";
import { resolve } from "node:path";
import { openDb, type Store } from "./db.ts";
import { DEFINITIONS, type Definition } from "./definitions.ts";
import { wilson } from "./insights.ts";
import { LOTTERY_RULE, lotteryOnEntryPool } from "../../lib/core/odds.ts";
import { lifetime, poolsWithMinutes, type Lifetime } from "./lifetimes.ts";
import { HOURS, type Curve } from "./survival.ts";
import { backing, enoughAlive } from "../../lib/core/best.ts";
import { aliveAt, isLaunch, launchWeights, launchWindows, weightedKM, weightedQuantile, weightedShare, windowKey, type WLife } from "./weights.ts";

/**
 * Solana Pulse workspace: the numbers behind the planned pages, on the data stored so far, for both definitions and
 * always with the sample size.
 *
 *   1 funnel       launched → ever traded → alive 1 h → alive 24 h → graduated → alive 7 d, by launchpad
 *   2 kill zone    when tokens die: distribution of the time of death, and how much surviving the first hours helps
 *   4 heatmap      alive by launch hour (UTC) × weekday: is the sample big enough, or only by hour
 *   5 degen index  the components per day, as a first look
 *   6 themes       can symbols be sorted into themes, and how much stays unsorted
 *   3 lottery      share of tokens reaching 2x/10x/100x/1000x of a fair baseline price (minutes with prices only:
 *                  stored from 2 December 2026)
 *
 *   npx tsx scripts/pulse/workspace.ts        prints everything; also out/workspace.json
 */

export type Pool = Awaited<ReturnType<typeof poolsWithMinutes>>[number] & {
  name: string; cohort_day: string; capture_kind: string; captured_at: string; sample_pages_total: number | null; window_key: string;
  /** the capture window "<from>/<to>" in UTC (windows.ts, from 8 December 2026); null before */
  capture_window: string | null;
  /** the token's age in hours when it was captured and its Token Info read (traits count only up to 24 h, 8 December 2026) */
  age_hours_at_capture: number | null;
  /** launches this pool stands for in its capture window (weights.ts) */
  w: number;
  info_status: number | null; gt_score: number | null; top10_pct: number | null; dev_holding_pct: number | null; has_developer: number | null;
  /** socials at launch from Token Info (from 7 December 2026); null when read before that (or the read failed) */
  socials: Socials | null;
};

/** "xweb": an X handle or a website; "none": no website, X, Telegram or Discord; "other": only Telegram or Discord. */
export type Socials = "xweb" | "none" | "other";
export function socialsOf(row: { websites?: string | null; twitter_handle?: string | null; telegram_handle?: string | null; discord_url?: string | null }): Socials | null {
  if (row.websites == null) return null;
  let sites: unknown[] = [];
  try { const v = JSON.parse(row.websites); if (Array.isArray(v)) sites = v; } catch { /* unreadable: treat as no website */ }
  if (sites.length || row.twitter_handle) return "xweb";
  return row.telegram_handle || row.discord_url ? "other" : "none";
}

export const LAUNCHPADS = ["pump-fun", "pumpswap", "meteora-dbc", "bags-fm", "raydium-launchlab", "letsbonk-fun", "moonit"];
/** Launchpads whose pools are new launches: every launch number uses these (PumpSwap = graduated pump.fun tokens). */
export const LAUNCH_PADS = LAUNCHPADS.filter(isLaunch);
const wlife = (p: Pool, definition: Definition): WLife => ({ ...lifetime(p.minutes, p.createdAt, p.observedAt, definition), w: p.w });

/**
 * Which captures the numbers use (Matej, 4 December 2026): the daily capture and its catch-ups only. The one-off
 * rebuild of 23–30 November (capture_kind 'backfill') stays stored but enters no number: it read pools 1–7 days old,
 * when CoinGecko's index lists a different mix of them than at birth, and every weighting error so far came from it.
 */
export const HEADLINE_KINDS = ["daily", "catchup"];
export const isHeadline = (kind: string) => HEADLINE_KINDS.includes(kind);

export async function load(db: Store): Promise<Pool[]> {
  const base = await poolsWithMinutes(db);
  const stored = await db.all<{ address: string; launchpad: string; name: string; cohort_day: string; capture_kind: string; sample_pages_total: number | null; sample_page: number | null; captured_at: string; capture_window: string | null; age_hours_at_capture: number | null; info_status: number | null; gt_score: number | null; top10_pct: number | null; dev_holding_pct: number | null; has_developer: number | null; websites: string | null; twitter_handle: string | null; telegram_handle: string | null; discord_url: string | null }>(
    `SELECT address, launchpad, name, cohort_day, capture_kind, sample_pages_total, sample_page, captured_at, capture_window, age_hours_at_capture, info_status, gt_score, top10_pct, dev_holding_pct, has_developer, websites, twitter_handle, telegram_handle, discord_url FROM pools WHERE capture_kind IN (${HEADLINE_KINDS.map((k) => `'${k}'`).join(", ")})`
  );
  const extra = new Map(stored.map((row) => [row.address, row]));
  const rows = base.filter((pool) => extra.has(pool.address)).map((pool) => { const row = extra.get(pool.address)!; return { ...pool, ...row, socials: socialsOf(row) }; });
  /* sampled pages are counted from every stored pool; only measured pools (with candles) get a weight */
  const isMeasured = new Set(base.map((p) => p.address));
  const weights = launchWeights(stored, (address) => isMeasured.has(address));
  return rows.map((pool) => ({ ...pool, window_key: windowKey(pool), w: weights.get(pool.address)! }));
}

/** Launches indexed per day on a launchpad: the mean over daily capture windows (launchWindows, the same numbers the
 * Overview and SOL ETF pages show). Null for PumpSwap (graduations, not launches). */
export function launchesPerDay(pools: Pool[], launchpad: string) {
  const values = launchWindows(pools).filter((w) => w.kind === "daily" && w.byLaunchpad[launchpad]).map((w) => w.byLaunchpad[launchpad].launches);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const ci = (k: number, n: number) => {
  const w = wilson(k, n);
  return n ? `${w.pct.toFixed(1)}% [${w.low.toFixed(1)}–${w.high.toFixed(1)}] n=${n}` : "-";
};

/* ---------- the minimum-alive rule (lib/core/best.ts) ---------- */
/** A KM point, or null when fewer than MIN_ALIVE tokens stand behind it; `alive` is that count. */
export const gatePoint = <P extends { hours: number }>(p: P, lives: Lifetime[]) => { const alive = aliveAt(lives, p.hours); return enoughAlive(alive) ? { ...p, alive } : null; };
/** A weighted KM quantile, or null when the curve does not reach it with MIN_ALIVE tokens still alive at that age. */
export const gatedQuantile = (lives: WLife[], q: number) => { const t = weightedQuantile(lives, q); return t !== null && enoughAlive(aliveAt(lives, t)) ? t : null; };
/** Age of the oldest sampled pool at its last read, in hours: how far the sample can see so far. */
export const observedHours = (group: Pool[]) => group.reduce((m, p) => Math.max(m, (p.observedAt - p.createdAt) / 3600), 0);

/* ---------- survival curves, weighted ---------- */
/** One curve, weighted by launches (weights.ts): ever alive share, KM points, median lifetime among ever alive. The
 * points end at the last hour with at least MIN_ALIVE tokens alive (lib/core/best.ts); medians likewise. */
export function weightedCurve(launchpad: string, definition: Definition, group: Pool[], at = HOURS): Curve & { weighted: true; afterGraduation: boolean; observedHours: number; aliveSoFar: Record<number, number>; aliveByHour: Record<number, number>; everK: number; everGraduated: number; pairs: Record<number, Record<number, [number, number]>>; plain: Record<number, [number, number]> } {
  const lives = group.map((p) => wlife(p, definition));
  const ever = weightedShare(lives.map((l) => ({ x: l.everAlive, w: l.w })));
  /* what stands behind each point (lib/core/best.ts): tokens alive at t, tokens whose state at t is known, and the
   * largest share of the alive tokens' weight from one capture window */
  const backingAt = (t: number) => backing(lives.map((l, i) => ({
    alive: l.everAlive && (l.hours > t || (l.censored && l.hours >= t)),
    known: !l.censored || l.hours >= t,
    w: l.w, window: group[i].window_key,
  })));
  return {
    launchpad, definition: definition.name, pools: lives.length, weighted: true, afterGraduation: launchpad === "pumpswap",
    everAlivePct: lives.length ? ever.pct : 0, observedHours: observedHours(group),
    /* tokens alive at 1 h, 24 h and 7 d, for "too few tokens observed this long yet (k so far)" */
    aliveSoFar: Object.fromEntries([1, 24, 72, 168].map((h) => [h, aliveAt(lives, h)])) as Record<number, number>,
    /* tokens alive at every grid hour, also past the last shown point: "k so far" on the Token report */
    aliveByHour: Object.fromEntries(at.map((h) => [h, aliveAt(lives, h)])) as Record<number, number>,
    /* One launchpad, plain counts (Token report, Overview pump.fun card; 4 December 2026): of the tokens alive at a
     * whose last read came at least b hours after creation (time to reach b, whatever happened), k were alive at b.
     * Selected by observation time, not by outcome, so no bias from tokens not yet old enough; share = k / n, Wilson
     * interval on the same k and n. plain[t]: of all tokens read at least t hours after creation, k alive at t. */
    pairs: Object.fromEntries(at.filter((a) => enoughAlive(aliveAt(lives, a))).map((a) => {
      const fromA = lives.map((l, i) => ({ l, span: (group[i].observedAt - group[i].createdAt) / 3600 })).filter((x) => aliveAt([x.l], a) > 0);
      return [a, Object.fromEntries(pairTargets(a).filter((b) => at.includes(b)).map((b) => { const n = fromA.filter((x) => x.span >= b); return [b, [n.filter((x) => aliveAt([x.l], b) > 0).length, n.length]]; }).filter(([, kn]) => (kn as number[])[1] > 0))];
    })) as Record<number, Record<number, [number, number]>>,
    plain: Object.fromEntries(at.map((t) => { const n = lives.filter((_, i) => (group[i].observedAt - group[i].createdAt) / 3600 >= t); return [t, [n.filter((l) => aliveAt([l], t) > 0).length, n.length]]; })) as Record<number, [number, number]>,
    /* ever alive and how many of them graduated: why a launchpad's curve can end at 1 h (5 December 2026) */
    everK: lives.filter((l) => l.everAlive).length,
    everGraduated: lives.filter((l, i) => l.everAlive && (group[i].curve_completed === 1 || (!!group[i].migrated_pool && group[i].migrated_pool !== group[i].address))).length,
    medianHours: gatedQuantile(lives, 0.5),
    medianAliveHours: gatedQuantile(lives.filter((l) => l.everAlive), 0.5),
    /* alive at t only falls with t, so the kept points are the curve up to its last shown hour */
    points: weightedKM(lives, at).map((p) => ({ ...p, backing: backingAt(p.hours) })).filter((p) => enoughAlive(p.backing.alive)),
  };
}

/** A curve per launchpad, largest sample first. PumpSwap is not shown (7 December 2026): most new PumpSwap pools in our
 * sample are not graduated pump.fun tokens (about a quarter by mint), so the sample is no cohort of graduates. */
export function weightedCurves(pools: Pool[], definition: Definition) {
  return LAUNCH_PADS.map((lp) => weightedCurve(lp, definition, pools.filter((p) => p.launchpad === lp))).filter((c) => c.pools > 0).sort((a, b) => b.pools - a.pools);
}

/** All launches pooled: every launchpad except PumpSwap, weighted by launches. */
export const launchCurve = (pools: Pool[], definition: Definition) => weightedCurve("all", definition, pools.filter((p) => isLaunch(p.launchpad)));

/* ---------- 1 funnel ---------- */
export function funnel(pools: Pool[], definition: Definition) {
  /* launchpads only; PumpSwap is not shown (weightedCurves) */
  return LAUNCH_PADS.map((launchpad) => {
    const group = pools.filter((p) => p.launchpad === launchpad);
    const lives = group.map((p) => wlife(p, definition));
    const [s1, s24, s168] = weightedKM(lives, [1, 24, 168]);
    const statusKnown = group.filter((p) => Number(p.status_age_hours ?? 0) >= 24);
    const isGrad = (p: Pool) => p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address);
    /* k and n are pool counts; share is weighted by launches (weights.ts) */
    const everTraded = weightedShare(group.map((p) => ({ x: p.minutes.length > 0, w: p.w })));
    const everAlive = weightedShare(lives.map((l) => ({ x: l.everAlive, w: l.w })));
    /* for "most ever alive" (Launchpads page): the ever-alive tokens behind the share (lib/core/best.ts) */
    const everBacking = backing(lives.map((l, i) => ({ alive: l.everAlive, known: true, w: l.w, window: group[i].window_key })));
    const graduated = weightedShare(statusKnown.map((p) => ({ x: isGrad(p), w: p.w })));
    return {
      launchpad, definition: definition.name, sampled: group.length, launchesPerDay: isLaunch(launchpad) ? launchesPerDay(pools, launchpad) : null,
      afterGraduation: !isLaunch(launchpad),
      everTraded: { k: everTraded.k, n: everTraded.n, share: everTraded.pct / 100 },
      everAlive: { k: everAlive.k, n: everAlive.n, share: everAlive.pct / 100 }, everBacking,
      /* null: fewer than MIN_ALIVE tokens alive at that age (aliveSoFar says how many) */
      alive1h: gatePoint(s1, lives), alive24h: gatePoint(s24, lives), alive7d: gatePoint(s168, lives),
      aliveSoFar: { 1: aliveAt(lives, 1), 24: aliveAt(lives, 24), 168: aliveAt(lives, 168) }, observedHours: observedHours(group),
      medianLifeHours: gatedQuantile(lives.filter((l) => l.everAlive), 0.5),
      graduated: isLaunch(launchpad) ? { k: graduated.k, n: graduated.n, share: graduated.pct / 100 } : null,
    };
  });
}

/* ---------- 2 kill zone ---------- */
const BINS: Array<[number, number, string]> = [[0, 5 / 60, "< 5 min"], [5 / 60, 0.25, "5–15 min"], [0.25, 1, "15–60 min"], [1, 3, "1–3 h"], [3, 6, "3–6 h"], [6, 12, "6–12 h"], [12, 24, "12–24 h"], [24, 72, "1–3 d"], [72, 168, "3–7 d"], [168, Infinity, "> 7 d"]];


export function killZone(pools: Pool[], definition: Definition, launchpads: string[]) {
  const group = pools.filter((p) => launchpads.includes(p.launchpad));
  const lives = group.map((p) => wlife(p, definition));
  const alive = lives.filter((l) => l.everAlive);
  const deaths = alive.filter((l) => !l.censored);
  const deathWeight = deaths.reduce((s, l) => s + l.w, 0);
  /* Last trade of any size (raw activity end), censored if the pool traded in the 24 h before it was read. */
  const lastTrade: WLife[] = group.map((p) => {
    const last = p.minutes.reduce((m, x) => Math.max(m, x.t), -Infinity);
    if (!Number.isFinite(last)) return { hours: 0, censored: false, everAlive: false, w: p.w };
    const censored = last > p.observedAt - 86_400;
    return { hours: censored ? (p.observedAt - p.createdAt) / 3600 : Math.max(0, (last + 60 - p.createdAt) / 3600), censored, everAlive: true, w: p.w };
  });
  const at = [1, 3, 6, 12, 24];
  const km = weightedKM(lives, at);
  const s = (h: number) => km.find((p) => p.hours === h)!;
  const ok24 = enoughAlive(aliveAt(lives, 24));
  /* Measurement floor: a token needs minTrades traded minutes to count as alive, so no death before about minTrades
   * minutes after launch can be seen. Bins wholly below it are "below floor", not empty. */
  const floorHours = definition.minTrades / 60;
  return {
    definition: definition.name, launchpads, pools: group.length, everAlive: alive.length, deathsObserved: deaths.length, censoredAlive: alive.length - deaths.length,
    weighted: true, floorMinutes: definition.minTrades,
    /* Median lifetime = weighted Kaplan–Meier median among tokens that ever had a real market (still-alive ones censored) */
    /* null where fewer than MIN_ALIVE tokens are still alive at that age (lib/core/best.ts) */
    deathQuartilesAmongAlive: [0.25, 0.5, 0.75].map((q) => gatedQuantile(alive, q)),
    lastAnyTradeQuartiles: [0.25, 0.5, 0.75].map((q) => gatedQuantile(lastTrade, q)),
    observedHours: observedHours(group),
    histogram: BINS.map(([lo, hi, label]) => {
      const inBin = deaths.filter((l) => l.hours >= lo && l.hours < hi);
      /* tooFew: fewer than MIN_ALIVE tokens still alive at the bin's start, so its deaths are not shown yet */
      return { label, k: inBin.length, share: deathWeight ? inBin.reduce((a, l) => a + l.w, 0) / deathWeight : 0, belowFloor: hi <= floorHours, partlyBelowFloor: lo < floorHours && hi > floorHours, tooFew: lo > 0 && !enoughAlive(aliveAt(alive, lo)), aliveAtStart: aliveAt(alive, lo) };
    }),
    /* P(alive at 24 h | alive at X) against P(alive at 24 h) from launch: "Y times the odds". */
    /* null when fewer than MIN_ALIVE tokens stand behind it: alive at X for survivalAtX, alive at 24 h for the rest */
    conditional24h: [1, 3, 6, 12].map((x) => ({
      x, survivalAtX: enoughAlive(aliveAt(lives, x)) ? s(x).survival : null, atRiskAtX: s(x).atRisk, aliveAtX: aliveAt(lives, x),
      p24GivenX: ok24 && s(x).survival > 0 ? s(24).survival / s(x).survival : null,
      times: ok24 && s(24).survival > 0 && s(x).survival > 0 ? s(24).survival / s(x).survival / s(24).survival : null,
    })),
    p24: ok24 ? s(24).survival : null, atRisk24: s(24).atRisk, alive24: aliveAt(lives, 24),
  };
}

/* ---------- 4 heatmap ---------- */
export function heatmap(pools: Pool[], definition: Definition, launchpads: string[]) {
  const group = pools.filter((p) => launchpads.includes(p.launchpad));
  const cells = new Map<string, { n: number; alive1h: number; ever: number; n24: number; alive24: number }>();
  const dates = new Map<number, Set<string>>();
  for (const p of group) {
    const created = new Date(p.createdAt * 1000);
    const hour = created.getUTCHours();
    const weekday = (created.getUTCDay() + 6) % 7; // 0 = Monday
    if (!dates.has(weekday)) dates.set(weekday, new Set());
    dates.get(weekday)!.add(created.toISOString().slice(0, 10));
    const life = lifetime(p.minutes, p.createdAt, p.observedAt, definition);
    for (const key of [`h${hour}`, `w${weekday}`, `c${weekday}:${hour}`, `b${Math.floor(hour / 4)}`]) {
      const cell = cells.get(key) ?? { n: 0, alive1h: 0, ever: 0, n24: 0, alive24: 0 };
      cell.n += 1;
      if (life.hours > 1) cell.alive1h += 1;
      if (life.everAlive) cell.ever += 1;
      if (p.observedAt - p.createdAt >= 86_400) {
        cell.n24 += 1;
        if (life.hours > 24) cell.alive24 += 1;
      }
      cells.set(key, cell);
    }
  }
  const sizes = [...cells.entries()].filter(([k]) => k.startsWith("c")).map(([, c]) => c.n).sort((a, b) => a - b);
  return {
    definition: definition.name, launchpads, pools: group.length,
    datesPerWeekday: Object.fromEntries([...dates.entries()].sort((a, b) => a[0] - b[0]).map(([w, set]) => [["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][w], set.size])),
    cellSize: { filled: sizes.length, of: 168, min: sizes[0] ?? 0, median: sizes[Math.floor(sizes.length / 2)] ?? 0, max: sizes.at(-1) ?? 0 },
    byHour: Array.from({ length: 24 }, (_, h) => ({ hour: h, ...cells.get(`h${h}`) })),
    byBlock: Array.from({ length: 6 }, (_, b) => ({ block: `${b * 4}–${b * 4 + 4} UTC`, ...cells.get(`b${b}`) })),
    byWeekday: Array.from({ length: 7 }, (_, w) => ({ weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][w], ...cells.get(`w${w}`) })),
  };
}

/** Chi-square test of "alive share is the same in every group" (k of n per group); p-value by Wilson–Hilferty. */
export function chiSquare(groups: Array<{ k: number; n: number }>) {
  const used = groups.filter((g) => g.n > 0);
  const K = used.reduce((s, g) => s + g.k, 0);
  const N = used.reduce((s, g) => s + g.n, 0);
  const p = K / N;
  let chi = 0;
  for (const g of used) {
    const e1 = g.n * p;
    const e0 = g.n * (1 - p);
    if (e1 > 0) chi += (g.k - e1) ** 2 / e1;
    if (e0 > 0) chi += (g.n - g.k - e0) ** 2 / e0;
  }
  const df = used.length - 1;
  const z = (Math.cbrt(chi / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
  const pValue = 0.5 * (1 - erf(z / Math.SQRT2));
  return { chi: chi, df, pValue, minExpected: Math.min(...used.map((g) => g.n * p)) };
}
function erf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/* ---------- 5 degen index components ---------- */
export function degenComponents(pools: Pool[], definition: Definition) {
  /* Per sampled 24 h window (daily captures and backfill days), weighted by launches: each pool stands for
   * launches/sampled pools of its launchpad that window. */
  const windows = new Map<string, Pool[]>();
  for (const p of pools) {
    if (!isLaunch(p.launchpad)) continue;
    const key = p.window_key;
    if (!windows.has(key)) windows.set(key, []);
    windows.get(key)!.push(p);
  }
  return [...windows.entries()].sort((a, b) => (a[0].split("|")[1] < b[0].split("|")[1] ? -1 : 1)).map(([key, group]) => {
    let launches = 0, alive24w = 0, eligible24w = 0, volume24 = 0, gradW = 0, gradEligibleW = 0, alive24k = 0, statusRead = 0;
    const byLaunchpad = new Map<string, Pool[]>();
    for (const p of group) {
      if (!byLaunchpad.has(p.launchpad)) byLaunchpad.set(p.launchpad, []);
      byLaunchpad.get(p.launchpad)!.push(p);
    }
    for (const [launchpad, list] of byLaunchpad) {
      const pages = Math.max(...list.map((p) => p.sample_pages_total ?? 0));
      const total = Math.max(pages * 20, list.length);
      const w = total / list.length;
      launches += total;
      for (const p of list) {
        const life = lifetime(p.minutes, p.createdAt, p.observedAt, definition);
        volume24 += w * p.minutes.filter((m) => m.t < p.createdAt + 86_400).reduce((s, m) => s + m.volume, 0);
        if (p.observedAt - p.createdAt >= 86_400) {
          eligible24w += w;
          if (life.hours > 24) { alive24w += w; alive24k += 1; }
        }
        if (Number(p.status_age_hours ?? 0) >= 24) {
          statusRead += 1;
          gradEligibleW += w;
          if (p.curve_completed === 1 || (p.migrated_pool && p.migrated_pool !== p.address)) gradW += w;
        }
      }
    }
    return {
      window: key, sampled: group.length, launches: Math.round(launches),
      /* null under MIN_ALIVE tokens alive at 24 h (lib/core/best.ts) */
      alive24hShare: eligible24w && enoughAlive(alive24k) ? alive24w / eligible24w : null, alive24k,
      graduationShare: gradEligibleW ? gradW / gradEligibleW : null,
      /* the share of the window's sampled tokens whose status was read at 24 h or older (15 December 2026): Market uses a
       * window's graduation share only from 90 %, so a window read only at its first minutes does not stand for it */
      statusRead24: group.length ? statusRead / group.length : 0,
      volumeFirst24hUsd: Math.round(volume24),
    };
  });
}

/* ---------- 3 lottery (rule in lib/core/odds.ts) ---------- */
export const LOTTERY = LOTTERY_RULE;

/**
 * The lottery (7 December 2026: peaks on the pool of the entry price, lib/core/odds.ts lotteryOnEntryPool). graduatedAt:
 * graduation time per sampled pool (graduations table); without it a pool counts as not graduated. PumpSwap pools are
 * graduated tokens already (their own row): no graduation of their own. `after` = the graduates' peaks after graduation
 * against the first price on the new pool.
 */
export function lottery(pools: Pool[], launchpads: string[], graduatedAt: Map<string, number> = new Map()) {
  const group = pools.filter((p) => launchpads.includes(p.launchpad));
  const priced = group.filter((p) => p.minutes.some((m) => m.close != null));
  const multiples: Array<{ m: number; w: number }> = [];
  const after: Array<{ m: number; w: number }> = [];
  let noBaseline = 0, mixedEntry = 0;
  for (const p of priced) {
    const r = lotteryOnEntryPool(p.minutes, p.createdAt, p.launchpad === "pumpswap" ? null : graduatedAt.get(p.address) ?? null);
    if (r.kind === "noBaseline") noBaseline += 1;
    else if (r.kind === "mixed") mixedEntry += 1;
    else {
      multiples.push({ m: r.onEntryPool, w: p.w });
      if (r.afterGraduation !== null) after.push({ m: r.afterGraduation, w: p.w });
    }
  }
  /* Several launchpads: weighted by launches (weights.ts), interval on the effective sample size; one launchpad: plain. */
  const weighted = launchpads.length > 1;
  const levels = (items: Array<{ m: number; w: number }>) => LOTTERY.multiples.map((x) => {
    const share = weightedShare(items.map((r) => ({ x: r.m >= x, w: weighted ? r.w : 1 })));
    const k = share.k;
    /* "1 in N": N = 1/p; the interval is the inverse of the share's interval. */
    /* a lower bound below 1e-9 % is 0 (floating point): the upper end of "1 in N" is then open (∞) */
    return { multiple: x, k, n: items.length, pct: share.pct, oneIn: k ? 100 / share.pct : null, oneInLow: share.high ? 100 / share.high : null, oneInHigh: share.low > 1e-9 ? 100 / share.low : null };
  });
  const nEff = weightedShare(multiples.map((r) => ({ x: false, w: weighted ? r.w : 1 }))).nEff;
  return {
    launchpads, weighted, nEff, pools: group.length, priced: priced.length, noBaseline, mixedEntry, measured: multiples.length,
    baselineFromMin: LOTTERY.baselineFromMin, baselineToMin: LOTTERY.baselineToMin,
    reached: levels(multiples),
    after: { measured: after.length, nEff: weightedShare(after.map((r) => ({ x: false, w: weighted ? r.w : 1 }))).nEff, reached: levels(after) },
  };
}

/* ---------- 6 themes ---------- */
export const THEMES: Record<string, RegExp> = {
  cats: /\b(cat|cats|kitty|kitten|meow|neko|popcat|mew|nyan|purr)\b|cat$|^cat/i,
  dogs: /\b(dog|dogs|doge|inu|shib|shiba|pup|puppy|woof|bonk|wif|corgi|pitbull|doggo|husky)\b|inu$|dog$/i,
  frogs: /\b(frog|pepe|toad|ribbit|kek|froggy)\b|pepe/i,
  ai: /\b(ai|agent|agents|gpt|bot|llm|neural|robot|agi|claude|grok|openai|deepseek|gemini|jensen|nvidia|gpu)\b|ai$|^ai/i,
  politics: /\b(trump|maga|biden|elon|musk|vance|obama|kamala|melania|barron|president|vote|election|potus|putin|xi)\b/i,
  animals_other: /\b(monkey|ape|apes|bear|bull|goat|penguin|panda|duck|fish|whale|hamster|rat|mouse|bird|owl|fox|wolf|lion|tiger|horse|pig|cow|chicken|bunny|rabbit|beary|moo)\b/i,
  money: /\b(rich|money|cash|gold|usd|dollar|million|billion|moon|pump|lambo|wealth|bank|coin|token|gem|100x|1000x)\b|rich$/i,
  internet: /\b(npc|chad|wojak|based|meme|lol|lmao|wtf|bro|sigma|rizz|gigachad|cope|degen|4chan|jeet|ser|gm|gn)\b/i,
};

export function themes(pools: Pool[], definition: Definition) {
  const symbolOf = (name: string) => (name ?? "").split(" / ")[0].trim();
  const rows = pools.map((p) => {
    const symbol = symbolOf(p.name);
    const matched = Object.entries(THEMES).filter(([, re]) => re.test(symbol)).map(([theme]) => theme);
    return { symbol, matched, life: lifetime(p.minutes, p.createdAt, p.observedAt, definition) };
  });
  const nonLatin = rows.filter((r) => /[^\x00-\x7F]/.test(r.symbol) && !/[A-Za-z]/.test(r.symbol)).length;
  return {
    pools: rows.length,
    unmatched: rows.filter((r) => !r.matched.length).length,
    multiple: rows.filter((r) => r.matched.length > 1).length,
    nonLatinOnly: nonLatin,
    byTheme: Object.keys(THEMES).map((theme) => {
      const group = rows.filter((r) => r.matched.includes(theme));
      return { theme, n: group.length, everAlive: group.filter((r) => r.life.everAlive).length, examples: group.slice(0, 12).map((r) => r.symbol) };
    }),
    unmatchedExamples: rows.filter((r) => !r.matched.length).slice(0, 40).map((r) => r.symbol),
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/workspace.ts")) {
  const db = await openDb();
  const pools = await load(db);
  await db.close();
  const defs = Object.values(DEFINITIONS);
  const result = {
    computedAt: new Date().toISOString(),
    pools: pools.length,
    funnel: defs.flatMap((d) => funnel(pools, d)),
    killZone: defs.flatMap((d) => [killZone(pools, d, LAUNCH_PADS), killZone(pools, d, ["pump-fun"]), killZone(pools, d, ["pumpswap"])]),
    heatmap: defs.flatMap((d) => [heatmap(pools, d, LAUNCH_PADS), heatmap(pools, d, ["pump-fun"])]),
    degen: defs.map((d) => ({ definition: d.name, windows: degenComponents(pools, d) })),
    themes: themes(pools, DEFINITIONS.default),
    lottery: [LAUNCH_PADS, ["pump-fun"], ["pumpswap"]].map((l) => lottery(pools, l)),
  };
  const out = resolve(import.meta.dirname, "../../out");
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, "workspace.json"), JSON.stringify(result, null, 2));

  const h = (x: number | null) => (x === null ? "-" : x < 1 ? `${Math.round(x * 60)} min` : x < 48 ? `${x.toFixed(1)} h` : `${(x / 24).toFixed(1)} d`);
  const km = (p: { survival: number; atRisk: number } | null) => (!p ? "- (< 5 alive)" : `${pct(p.survival)} /${p.atRisk}`);
  console.log(`pools: ${pools.length}\n\n1 FUNNEL (KM survival with pools still at risk; graduation among pools whose status was read at ≥ 24 h)`);
  for (const d of defs) {
    console.log(`  ${d.name}`);
    for (const f of result.funnel.filter((x) => x.definition === d.name)) {
      console.log(`    ${f.launchpad.padEnd(18)} launches/day ${f.launchesPerDay ? Math.round(f.launchesPerDay).toLocaleString("en-US").padStart(6) : "     -"}  sampled ${String(f.sampled).padStart(4)}  traded ${pct(f.everTraded.k / f.everTraded.n).padStart(6)}  ever alive ${pct(f.everAlive.k / f.everAlive.n).padStart(6)}  1h ${km(f.alive1h).padStart(11)}  24h ${km(f.alive24h).padStart(10)}  grad ${f.graduated ? ci(f.graduated.k, f.graduated.n) : "n/a (graduated already)"}  7d ${km(f.alive7d)}`);
    }
  }
  console.log("\n2 KILL ZONE");
  for (const k of result.killZone) {
    console.log(`  ${k.definition} ${k.launchpads.length > 1 ? "all" : k.launchpads[0]}: pools ${k.pools}, ever alive ${k.everAlive} (deaths seen ${k.deathsObserved}, still alive ${k.censoredAlive})`);
    console.log(`    death among ever-alive: Q1 ${h(k.deathQuartilesAmongAlive[0])}, median ${h(k.deathQuartilesAmongAlive[1])}, Q3 ${h(k.deathQuartilesAmongAlive[2])};  last trade of any size: Q1 ${h(k.lastAnyTradeQuartiles[0])}, median ${h(k.lastAnyTradeQuartiles[1])}, Q3 ${h(k.lastAnyTradeQuartiles[2])}`);
    console.log(`    deaths by age: ${k.histogram.map((b) => `${b.label} ${b.k}`).join(", ")}`);
    console.log(`    P(alive 24 h) from launch ${k.p24 === null ? "-" : pct(k.p24)} /${k.atRisk24}; ${k.conditional24h.map((c) => `if alive at ${c.x} h (${c.survivalAtX === null ? "-" : pct(c.survivalAtX)} /${c.atRiskAtX}): ${c.p24GivenX === null ? "-" : pct(c.p24GivenX)} = ${c.times === null ? "-" : c.times.toFixed(1)}×`).join("; ")}`);
  }
  console.log("\n4 HEATMAP (launch time UTC)");
  for (const m of result.heatmap) {
    console.log(`  ${m.definition} ${m.launchpads.length > 1 ? "all" : m.launchpads[0]}: pools ${m.pools}; dates per weekday ${JSON.stringify(m.datesPerWeekday)}; weekday×hour cells filled ${m.cellSize.filled}/168, n per cell min ${m.cellSize.min} median ${m.cellSize.median} max ${m.cellSize.max}`);
    const test = chiSquare(m.byHour.map((x) => ({ k: x.ever ?? 0, n: x.n ?? 0 })));
    const testBlock = chiSquare(m.byBlock.map((x) => ({ k: x.ever ?? 0, n: x.n ?? 0 })));
    console.log(`    ever alive by hour: χ² ${test.chi.toFixed(1)} df ${test.df} p ${test.pValue.toFixed(3)} (min expected ${test.minExpected.toFixed(1)}); by 4 h block: χ² ${testBlock.chi.toFixed(1)} df ${testBlock.df} p ${testBlock.pValue.toFixed(3)}`);
    console.log(`    by 4 h block: ${m.byBlock.map((b) => `${b.block}: ever ${ci(b.ever ?? 0, b.n ?? 0)}, 24h ${ci(b.alive24 ?? 0, b.n24 ?? 0)}`).join(" | ")}`);
    if (m.launchpads.length > 1) console.log(`    by hour (ever alive, n): ${m.byHour.map((x) => `${x.hour}h ${x.n ? pct((x.ever ?? 0) / x.n) : "-"}/${x.n ?? 0}`).join(" ")}`);
  }
  console.log("\n5 DEGEN INDEX components per sampled window (weighted by launches)");
  for (const g of result.degen) {
    console.log(`  ${g.definition}`);
    for (const w of g.windows) console.log(`    ${w.window.padEnd(20)} sampled ${String(w.sampled).padStart(4)}  launches ${w.launches.toLocaleString("en-US").padStart(7)}  alive 24h ${w.alive24hShare === null ? "   -" : pct(w.alive24hShare).padStart(6)}  graduated ${w.graduationShare === null ? "   -" : pct(w.graduationShare).padStart(6)}  volume first 24h ${w.volumeFirst24hUsd.toLocaleString("en-US")} $`);
  }
  console.log("\n3 LOTTERY (baseline: volume-weighted price of minutes 5–15; peak: best later minute close with ≥ 50 $ volume)");
  for (const l of result.lottery) {
    console.log(`  ${l.launchpads.length > 1 ? "all" : l.launchpads[0]}: pools ${l.pools}, with prices ${l.priced}, no trade in minutes 5–15 ${l.noBaseline}, measured ${l.measured}`);
    if (l.measured) console.log(`    ${l.reached.map((r) => `${r.multiple}x: ${r.k}/${r.n} = 1 in ${r.oneIn ? r.oneIn.toFixed(0) : "> " + r.n} [${r.oneInLow?.toFixed(0) ?? "-"}–${r.oneInHigh?.toFixed(0) ?? "∞"}]`).join("; ")}`);
  }
  const t = result.themes;
  console.log(`\n6 THEMES (from the symbol in the pool name): ${t.pools} pools, unmatched ${t.unmatched} (${pct(t.unmatched / t.pools)}), more than one theme ${t.multiple}, non-Latin only ${t.nonLatinOnly}`);
  for (const theme of t.byTheme) console.log(`    ${theme.theme.padEnd(14)} n ${String(theme.n).padStart(4)}  ever alive ${theme.n ? pct(theme.everAlive / theme.n) : "-"}  e.g. ${theme.examples.join(", ")}`);
  console.log(`    unmatched e.g. ${t.unmatchedExamples.join(", ")}`);
}
