import { MIN_ALIVE } from "./best";
import { per100 } from "./odds";
import { curveHourAt, dayAfter, gridLabel, type Pairs, type Plain } from "./outlook";
import { dexName } from "./pools";
import type { HalfLife } from "./token-metrics";
import type { TraitRow } from "./token-traits";

/**
 * Token report v3, "fate" (13 December 2026, Matej): one function that gives a token's state and every number for the
 * top of the report, with no UI. Only what the report already reads and the curves and results of Odds; methodology
 * frozen, no new call. Counts are written as on Odds (per100: "24 in 100", "about 1 in 70", "3 of 41" under 5).
 *
 * States in decision order (14 December 2026, Matej; LABEL_RULE is the text the page shows):
 *   ESTABLISHED   alive, older than 30 days, with a coin page on CoinGecko (as BONK)
 *   SURVIVOR      alive and older than 7 days: the A layout with the "past our curve" look
 *   ALIVE         any other live token, graduated or not: on its launchpad's curve when the curve reaches its age
 *   GRADUATED     a graduate that is dead or never had a real market (pump.fun → PumpSwap; Meteora DBC → DAMM v2 …)
 *   NO_MARKET_YET younger than 24 h with no real market yet (14 December 2026, Matej): not "never alive" so early
 *   NEVER_ALIVE   24 h or older and never had a real market
 *   DEAD          had a real market and lost it
 *
 * A dead or never alive token is never "outside our curves": with a known launchpad its numbers come from that
 * launchpad's curve at any age.
 */
export type FateState = "ALIVE" | "SURVIVOR" | "DEAD" | "NO_MARKET_YET" | "NEVER_ALIVE" | "GRADUATED" | "ESTABLISHED";

/** One launchpad's curve as the survival cache stores it (scripts/pulse/workspace.ts weightedCurve). */
export type FateCurve = {
  launchpad: string; pools: number; everAlivePct: number; everK?: number; everGraduated?: number;
  points: Array<{ hours: number; survival: number; atRisk: number }>;
  plain?: Plain; pairs?: Pairs; aliveByHour?: Record<string | number, number>;
};
type Flow = { buys: number; sells: number; buyers: number; sellers: number };
type Reached = { multiple: number; k: number; n: number };

export type FateInput = {
  launch: {
    /** the launch pool is a launchpad's (lib/core/pools.ts launchOf) */
    known: boolean;
    /** the launchpad (its DEX id) when known */
    launchpad: string | null;
    createdAt: number; ageHours: number; oldestAt: number;
    /** a graduate: hours since its launchpad launch (a pump.fun graduate: its pump.fun pool), null when not listed */
    launchAgeHours?: number | null;
  };
  /** the token has a coin page on CoinGecko (coingecko_coin_id in Token Info), for ESTABLISHED */
  coinPage: boolean;
  status: { alive: boolean; everAlive: boolean; lifetimeHours: number };
  /** a graduate: its launchpad, graduation time (null when CoinGecko gives none) and the new pool's live liquidity */
  graduation: { launchpad: string; at: number | null; newPool: string | null; newPoolDex: string | null; liquidity: number | null } | null;
  /** the launchpad's curve (null: not a launchpad we sample) and the all-launches curve's plain counts */
  curve: FateCurve | null;
  allPlain: Plain | null;
  traits: TraitRow[];
  /** traits are measured on pump.fun tokens only (Odds) */
  traitsLaunchpad: string;
  signals: { halfLife: HalfLife | null; holders: Array<{ t: number; n: number }>; flow24: Flow | null; traders: { n: number; exited: number } | null };
  /** Graduation theater for the launchpad: median new-pool liquidity and how many graduates it stands on */
  graduates: { median: number | null; known: number } | null;
  /** the launchpad's graduation share as Launchpads' League table shows it (status read at 24 h or older, weighted by
   * launches; 14 December 2026: before, ever-alive graduates over all launches, a different and smaller count) */
  graduatedOf?: { k: number; n: number; share?: number } | null;
  /** Odds, "after graduation" row of the launchpad */
  afterGraduation: { measured: number; reached: Reached[] } | null;
};

/** k of n with Odds' wording; `share` is k / n unless a weighted percent is given */
export type Count = { k: number; n: number; share: number; text: string };
const count = (k: number, n: number, pct?: number): Count => ({ k, n, share: pct !== undefined ? pct / 100 : n ? k / n : 0, text: per100({ k, n, pct }) });

/** "40 min", "5.5 h", "3.2 days" */
export const hoursText = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);

/** a rough time, as people say it: "40 min", "13 h", "2.5 days" (the remaining half-life is read between grid hours) */
export const aboutHours = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${+(h / 24).toFixed(1)} days`);

/** a graduate's after-graduation row needs this many graduates (the page's MIN_AFTER) */
export const MIN_AFTER = 10;
/** Graduation theater: a median needs this many graduates with a known liquidity (the Launchpads page) */
export const MIN_GRADUATES = 10;

export type HalfLifeLeft =
  /** within `after` hours (first grid hour where S(t)/S(A) <= 0.5); `approx`: linear between the two grid hours around it */
  | { kind: "within"; from: number; at: number; after: number; approx: number; text: string }
  /** the curve ends (fewer than 5 alive after) before half are gone: at its last shown hour this share was still alive */
  | { kind: "notReached"; from: number; lastShown: number; after: number; stillAlive: number; text: string }
  /** fewer than 5 tokens alive at its age on the curve */
  | { kind: "tooFew"; from: number; text: string };

/**
 * Remaining half-life on the launchpad's Kaplan–Meier curve: the time after A (the grid hour at the token's age) at which
 * S(t) / S(A) falls to one half. Only points with 5+ tokens alive (the curve stops before that); none past the last.
 */
export function remainingHalfLife(curve: FateCurve, ageHours: number): HalfLifeLeft {
  const from = curveHourAt(curve.plain, ageHours);
  const shown = curve.points.filter((p) => p.atRisk >= MIN_ALIVE).sort((a, b) => a.hours - b.hours);
  const a = shown.find((p) => p.hours === from);
  if (!a || a.survival <= 0) return { kind: "tooFew", from, text: `Fewer than ${MIN_ALIVE} tokens were still alive at ${gridLabel(from)}, too few to say.` };
  let prev = a;
  for (const p of shown.filter((x) => x.hours > from)) {
    const r = p.survival / a.survival;
    if (r <= 0.5) {
      const r0 = prev.survival / a.survival;
      const approx = prev.hours + ((r0 - 0.5) / (r0 - r || 1)) * (p.hours - prev.hours) - from;
      return { kind: "within", from, at: p.hours, after: p.hours - from, approx, text: `Half of them were dead within about ${aboutHours(Math.max(approx, 1 / 60))} more.` };
    }
    prev = p;
  }
  const last = shown.at(-1)!;
  const still = last.survival / a.survival;
  return { kind: "notReached", from, lastShown: last.hours, after: last.hours - from, stillAlive: still, text: last.hours === from
    ? `Fewer than ${MIN_ALIVE} tokens were observed alive past ${gridLabel(from)}, so we can't say yet how fast they died.`
    : `More than half of the tokens alive at ${gridLabel(from)} were still alive at ${gridLabel(last.hours)} (${Math.round(still * 100)} in 100), the last age with ${MIN_ALIVE}+ alive.` };
}

/** Of the launchpad's tokens alive at A (its age to the hour, rounded down: its state there is known), alive a day later (A + 24 h on
 * the hourly grid; plain k of n; outlook.ts). */
function dayLater(curve: FateCurve, ageHours: number, name: string) {
  const from = curveHourAt(curve.plain, ageHours), to = dayAfter(curve.pairs, from);
  const aliveAtA = Number(curve.aliveByHour?.[from] ?? 0);
  const kn = to !== null ? curve.pairs?.[from]?.[to] : undefined;
  if (aliveAtA < MIN_ALIVE || to === null || !kn || !kn[1]) return { from, to, aliveAtA, count: null, text: `Too few ${name} tokens alive at ${gridLabel(from)} were observed that long yet.` };
  const c = count(kn[0], kn[1]);
  return { from, to, aliveAtA, count: c, text: `${from === 0 ? `Of ${name} tokens that had a real market` : `Of ${name} tokens still alive at ${gridLabel(from)}`}, ${c.text} were still alive ${to - from === 24 ? "a day later" : `at ${gridLabel(to)}`}.` };
}

/** The fate card's lead (Token report v3): its big line, the sentence under it, and the one sentence a share on X and
 * the shared-link card carry ("$SYM" there stands for the token's symbol, which the page puts in). */
export type Headline = { big: string; text: string; share: string };

/** A curve to draw, only where 5+ are alive (the curve rule): for a live token Kaplan–Meier of the launchpad's tokens
 * that ever had a real market; for a dead one plain counts of all launches, never alive ones included (in n, never in k). */
export type FatePoint = { hours: number; pct: number; k?: number; n?: number };

/** Live signals from the report's own reads */
function liveSignals(s: FateInput["signals"]) {
  const h = s.holders.length > 1 ? { from: s.holders[0].n, to: s.holders.at(-1)!.n, days: Math.round((s.holders.at(-1)!.t - s.holders[0].t) / 86_400) } : null;
  return {
    /** hourly volume over the last 72 h: halving (with its half-life), growing, or too few traded hours */
    volume: s.halfLife ? (s.halfLife.kind === "halving" ? { direction: "falling" as const, halfLifeHours: s.halfLife.hours } : s.halfLife.kind === "growing" ? { direction: "rising" as const, halfLifeHours: null } : { direction: "tooFew" as const, halfLifeHours: null, tradedHours: s.halfLife.points }) : null,
    holders: h ? { ...h, change: h.from ? h.to / h.from - 1 : null } : null,
    /** 24 h buys / sells (CoinGecko, top pools added up); ratio null with no sells */
    buySell24: s.flow24 ? { buys: s.flow24.buys, sells: s.flow24.sells, ratio: s.flow24.sells ? s.flow24.buys / s.flow24.sells : null, buyers: s.flow24.buyers, sellers: s.flow24.sellers } : null,
    /** top traders (by realized PnL) with no balance left */
    tradersExited: s.traders ? { k: s.traders.exited, n: s.traders.n, text: `${s.traders.exited} of ${s.traders.n}` } : null,
  };
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** the curve's points with 5+ alive, in order (the curve stops before fewer) */
const lastShownPoints = (curve: FateCurve) => curve.points.filter((p) => p.atRisk >= MIN_ALIVE).sort((a, b) => a.hours - b.hours);

/** The largest grid hour (to 7 days) with tokens read that long: plain k of n alive then. */
const plainAt = (plain: Plain | undefined | null, hours: number) => { const kn = plain?.[hours]; return kn && kn[1] > 0 ? { hours, k: kn[0], n: kn[1] } : null; };

/** How we label a token (14 December 2026, Matej): the "i" next to every status on the report, and Method. */
export const LABEL_RULE = "How we label a token, in this order. Established: alive, older than 30 days, with a coin page on CoinGecko. Survivor: alive and older than 7 days. Alive: any other live token, whatever its launchpad, graduated or not. Graduated: left its launchpad's curve for a new pool and is now dead or never had a real market there. Dead: had a real market and lost it. No real market yet: younger than 24 h and has not reached the bar. Never alive: 24 h or older and never had a real market. Age counts from its launchpad launch; with no launch pool among its top pools, from the oldest top pool (a floor).";

/** E needs this many days alive and a coin page on CoinGecko; a survivor is alive past 7 days (14 December 2026, Matej) */
export const ESTABLISHED_DAYS = 30;
export const SURVIVOR_HOURS = 168;
/** under this age a token with no real market is "No real market yet", from it "Never had a real market" */
export const NO_MARKET_YET_HOURS = 24;

/** What graduates of a launchpad did after graduation (Odds) and the new pool's liquidity against their median
 * (Graduation theater): the graduate state (D) and an alive graduate (A) share it. */
function graduateFacts(x: FateInput, g: NonNullable<FateInput["graduation"]>, curve: FateCurve | null) {
  const m = x.graduates;
  const median = m && m.known >= MIN_GRADUATES ? m.median : null;
  const after = x.afterGraduation && x.afterGraduation.measured >= MIN_AFTER ? x.afterGraduation : null;
  const reach = (mult: number) => { const r = after?.reached.find((y) => y.multiple === mult); return r ? count(r.k, r.n) : null; };
  const gName = dexName(g.launchpad), to = g.newPoolDex ? dexName(g.newPoolDex) : "a new pool";
  const doubled = reach(2), tenX = reach(10);
  const day = g.at !== null ? new Date(g.at * 1000).toUTCString().slice(5, 11).replace(/^0/, "") : null;
  const text = after && doubled
    ? `Of ${gName} graduates in our sample, ${doubled.text} doubled from their first price on the new pool; ${tenX && tenX.k ? `${tenX.text} reached 10×` : `none${tenX ? ` of ${tenX.n.toLocaleString("en-US")}` : ""} reached 10×`}.`
    : `Fewer than ${MIN_AFTER} ${gName} graduates were measured after graduation in our sample so far.`;
  return {
    to, day, text,
    /** "Of pump.fun graduates, 25 in 100 doubled from their first price on the new pool" (one line, for an alive graduate) */
    line: after && doubled ? `Of ${gName} graduates, ${doubled.text} doubled from their first price on the new pool.` : text,
    graduatedShare: x.graduatedOf && x.graduatedOf.n ? count(x.graduatedOf.k, x.graduatedOf.n, x.graduatedOf.share !== undefined ? x.graduatedOf.share * 100 : undefined) : null,
    afterGraduation: after ? { measured: after.measured, doubled, tenX } : null,
    liquidity: { newPool: g.newPool, newPoolDex: g.newPoolDex, usd: g.liquidity, median, graduates: m?.known ?? 0, ratio: g.liquidity !== null && median ? g.liquidity / median : null },
  };
}

/**
 * The state, in this order (14 December 2026, Matej):
 *   ESTABLISHED  alive, older than 30 days, and a coin page on CoinGecko (BONK)
 *   SURVIVOR     alive and older than 7 days, but not established: the A layout, "older than our curves"
 *   ALIVE        every other alive token, whatever its launchpad, graduated or not
 *   GRADUATED    a graduate that is dead or never had a real market
 *   NEVER_ALIVE, DEAD
 * The age is from its launchpad launch (a graduated pump.fun token: its pump.fun pool, when CoinGecko lists it); with no
 * launch to place, the oldest top pool's age, a floor.
 */
export function fate(x: FateInput) {
  const { launch, status } = x;
  const lp = launch.known ? launch.launchpad : null;
  const statusWord = status.alive ? "alive" as const : status.everAlive ? "dead" as const : "never" as const;
  const base = { launchpad: lp, status: statusWord, ageHours: launch.known ? launch.ageHours : null };
  const now = launch.createdAt + launch.ageHours * 3600;
  const oldestDays = Math.floor((now - launch.oldestAt) / 86_400);

  if (status.alive) return aliveFate(x, base, oldestDays);

  const { curve } = x;
  const name = lp ? dexName(lp) : "";
  if (x.graduation) {
    const g = x.graduation, gf = graduateFacts(x, g, curve);
    /* the headline is its death (14 December 2026, Matej): how long it lived after graduating. The lifetime counts from
     * the report's launch (a pump.fun graduate: its new pool, so graduation; another launchpad's: its launch pool) */
    const sinceLaunchToGrad = g.at !== null ? Math.max(0, (g.at - launch.createdAt) / 3600) : g.launchpad === "pump-fun" ? 0 : null;
    const diedAfterGraduation = status.everAlive && sinceLaunchToGrad !== null ? Math.max(0, status.lifetimeHours - sinceLaunchToGrad) : null;
    const big = !status.everAlive ? "Never had a real market after graduating" : diedAfterGraduation !== null ? `Died ${hoursText(diedAfterGraduation)} after graduating` : "Died after graduating";
    return {
      state: "GRADUATED" as const, ...base, launchpad: g.launchpad,
      headline: { big, text: gf.text, share: `$SYM graduated to ${gf.to}${status.everAlive ? diedAfterGraduation !== null ? ` and died ${hoursText(diedAfterGraduation)} later` : " and died" : " and never had a real market there"}. ${gf.text}` } satisfies Headline,
      /** where it went ("PumpSwap") and the day it graduated, for the state line */
      graduatedTo: gf.to, graduatedDay: gf.day, diedAfterGraduation,
      graduatedAt: g.at, hoursSinceGraduation: g.at !== null ? launch.createdAt <= g.at ? launch.ageHours - (g.at - launch.createdAt) / 3600 : launch.ageHours : null,
      /** launches of this launchpad in our sample that graduated */
      graduatedShare: gf.graduatedShare,
      /** graduates that doubled / reached 10× from their first price on the new pool (Odds); null under MIN_AFTER */
      afterGraduation: gf.afterGraduation,
      liquidity: gf.liquidity,
    };
  }

  /* the launch traits (Odds) and the live signals: an alive token's cards, also for a token with no real market */
  const traitsNote = lp && lp !== x.traitsLaunchpad && x.traits.length ? `measured on ${dexName(x.traitsLaunchpad)} tokens` : null;
  const marketless = { traits: x.traits, traitsNote, signals: liveSignals(x.signals) };
  const everK = curve ? curve.everK ?? Math.round((curve.pools * curve.everAlivePct) / 100) : 0;

  /* younger than 24 h with no real market yet (14 December 2026, Matej): the launchpad's share that ever got one */
  if (!status.everAlive && launch.known && launch.ageHours < NO_MARKET_YET_HOURS) {
    const ever = lp && curve && curve.pools ? count(everK, curve.pools, curve.everAlivePct) : null;
    const text = ever ? `Of ${name} launches in our sample, ${ever.text} ever got a real market.` : "Its launchpad is not one we sample, so there is no share to compare it with.";
    return { state: "NO_MARKET_YET" as const, ...base, ...marketless, everAlive: ever,
      headline: { big: ever ? ever.text : "No real market yet", text, share: `$SYM has no real market yet at ${hoursText(launch.ageHours)}.${ever ? ` ${text}` : ""}` } satisfies Headline };
  }

  if (!status.everAlive) {
    /* never alive, as on the cohort card: 100 − the curve's (weighted) ever-alive share; the count from everK */
    const never = lp && curve && curve.pools ? count(curve.pools - everK, curve.pools, 100 - curve.everAlivePct) : null;
    const text = never ? `Like ${never.text} ${name} launches in our sample.` : "Its launch pool is not among its top pools, so there is no launchpad to compare it with.";
    return { state: "NEVER_ALIVE" as const, ...base, ...marketless, neverAlive: never, text: never ? `Like ${never.text} sampled tokens of its launchpad, it never had a real market.` : null,
      headline: { big: "Never had a real market", text, share: never ? `$SYM never had a real market, like ${never.text} ${name} launches in our sample.` : "$SYM never had a real market." } satisfies Headline };
  }

  /* the largest grid hour not after its age at death, as the page (lib/server/token.ts cohortAtDeath), from 1 h;
   * plain counts of all tokens read that long: never alive ones are in n and never in k, so they count as dead by then.
   * With fewer than 5 tokens alive there, none (the curve rule). */
  const at = Math.min(168, curveHourAt(curve?.plain, Math.max(1, status.lifetimeHours)));
  const kn = lp && curve ? plainAt(curve.plain, at) : null;
  const dead = kn && kn.k >= MIN_ALIVE ? count(kn.n - kn.k, kn.n) : null;
  const big = lp ? `Died at ${hoursText(status.lifetimeHours)}` : "Dead";
  const sub = dead ? `${cap(dead.text)} ${name} launches were dead by ${gridLabel(at)} too.`
    : lp ? `Fewer than ${MIN_ALIVE} ${name} tokens were still alive at ${gridLabel(at)}, too few to compare.` : "Its launch pool is not among its top pools, so there is no launchpad curve to place it on.";
  return { state: "DEAD" as const, ...base, diedAtHours: status.lifetimeHours, atGridHour: at, deadByThen: dead, neverAliveCounted: "as dead" as const,
    text: dead ? `It died at ${hoursText(status.lifetimeHours)}; ${dead.text} sampled tokens of its launchpad were dead by ${gridLabel(at)} too.` : null,
    headline: { big, text: sub, share: lp ? `$SYM died at ${hoursText(status.lifetimeHours)}. ${sub}` : `$SYM is dead. ${sub}` } satisfies Headline,
    curve: allLaunchesCurve(lp ? curve : null) };
}

/** B's curve (15 December 2026, Matej): the share of all launches still alive at each age, the launchpad's weighted
 * Kaplan–Meier curve as Survival draws it (ever-alive share × survival of those that ever had a real market), at every
 * point with 5+ alive. Before, plain counts at each grid hour: their group shrinks with age (only launches read that
 * long), so the line could rise (Raydium LaunchLab near 2 days). The estimate is the one Survival already shows. */
function allLaunchesCurve(curve: FateCurve | null): FatePoint[] {
  return curve ? lastShownPoints(curve).map((p): FatePoint => ({ hours: p.hours, pct: Math.max(0, Math.min(1, p.survival)) })) : [];
}

type Base = { launchpad: string | null; status: "alive" | "dead" | "never"; ageHours: number | null };

function aliveFate(x: FateInput, base: Base, oldestDays: number) {
  const { launch, curve } = x;
  const g = x.graduation;
  /* the launchpad whose curve it follows: a graduate's launchpad, else its launch pool's */
  const lp = g ? g.launchpad : launch.known ? launch.launchpad : null;
  const name = lp ? dexName(lp) : "";
  /* age from the launchpad launch; none for a graduate whose launch pool CoinGecko no longer lists, or no launch to place */
  const age = g ? x.launch.launchAgeHours ?? null : launch.known ? launch.ageHours : null;
  /* the age the rule reads: from launch, else at least as old as its oldest top pool */
  const ruleHours = Math.max(age ?? 0, launch.known ? launch.ageHours : 0, oldestDays * 24);
  const week = plainAt(x.allPlain, 168);
  const lived7d = week ? count(week.k, week.n) : null;
  const signals = liveSignals(x.signals);
  const ageWords = age !== null ? aboutHours(age) : `${oldestDays}+ days`;

  if (ruleHours > ESTABLISHED_DAYS * 24 && x.coinPage) {
    const tail = lived7d ? `In our sample only ${lived7d.text} new tokens lived 7 days.` : "";
    return {
      state: "ESTABLISHED" as const, ...base, launchpad: lp, ageHours: age,
      headline: { big: "Established token", text: `Our curves follow new launches. ${tail}`.trim(), share: `$SYM: an established token. ${tail}`.trim() } satisfies Headline,
      /** whole days since the oldest top pool (a floor), and its date when there is no launch to place */
      oldestDays, oldestPoolAt: age === null ? launch.oldestAt : null,
      lived7d, text: lived7d ? `Only ${lived7d.text} new tokens in our sample lived 7 days.` : null,
      signals,
    };
  }

  const survivor = ruleHours > SURVIVOR_HOURS;
  const gf = g ? graduateFacts(x, g, curve) : null;
  const traits = x.traits;
  const traitsNote = lp && lp !== x.traitsLaunchpad && traits.length ? `measured on ${dexName(x.traitsLaunchpad)} tokens` : null;
  const common = { ...base, launchpad: lp, ageHours: age, traits, traitsNote, signals, graduate: gf ? { to: gf.to, day: gf.day, line: gf.line, liquidity: gf.liquidity } : null };

  /* A on its launchpad's curve: under 7 days, at a grid hour the curve still shows (5+ alive) */
  const lastShown = curve?.points.filter((p) => p.atRisk >= MIN_ALIVE).at(-1)?.hours ?? -1;
  if (!survivor && lp && curve && age !== null && age < 168 && curveHourAt(curve.plain, age) <= lastShown) {
    const dl = dayLater(curve, age, name);
    const ever = curve.everAlivePct / 100;
    return {
      state: "ALIVE" as const, view: "curve" as const, ...common, gridHour: curveHourAt(curve.plain, age),
      headline: { big: dl.count ? dl.count.text : "Too few yet", text: dl.text, share: `$SYM is alive at ${hoursText(age)}. ${dl.text}` } satisfies Headline,
      /* Kaplan–Meier of the launchpad's tokens that ever had a real market (survival / ever-alive share), 5+ alive */
      curve: ever > 0 ? lastShownPoints(curve).map((p): FatePoint => ({ hours: p.hours, pct: Math.min(1, p.survival / ever) })) : [],
      sample: { launches: curve.pools, everAlive: curve.everK ?? null },
      dayLater: dl,
      halfLifeLeft: remainingHalfLife(curve, age),
    };
  }

  /* a graduate whose launch pool CoinGecko no longer lists: it is at least as old as its oldest top pool (the rule's
   * floor); that floor places it on the plain counts ("lived at least this long"), written with "+" */
  const floor = age === null && g && ruleHours > 0 ? ruleHours : null;
  /* past the curve (a survivor, or younger than 7 days where fewer than 5 are alive at its age): how many of its
   * launchpad's launches lived this long, plain counts of all launches (never alive ones in n) */
  const placed = age ?? floor;
  if (lp && curve && placed !== null) {
    const at = Math.min(168, curveHourAt(curve.plain, placed));
    const kn = plainAt(curve.plain, at);
    const lived = kn ? count(kn.k, kn.n) : null;
    const long = at >= 168 ? "lived 7 days, the end of our curves" : "lived this long";
    const text = !lived ? `None of the ${name} launches in our sample were read this long yet.`
      : lived.k === 0 ? `None of ${lived.n.toLocaleString("en-US")} ${name} launches in our sample ${long}.`
        : `Only ${lived.text} ${name} launches in our sample ${long}.`;
    const words = age !== null ? ageWords : placed >= 48 ? `${Math.floor(placed / 24)}+ days` : `${Math.floor(placed)}+ h`;
    const big = `${survivor ? "Survivor" : "Alive"} · ${words}`;
    return {
      state: survivor ? "SURVIVOR" as const : "ALIVE" as const, view: "past" as const, ...common,
      headline: { big, text, share: `$SYM is ${survivor ? "a survivor" : "alive"} at ${words}. ${text}` } satisfies Headline,
      lived, livedAt: at, ageText: words, ageFloor: age === null,
      /* the same curve as A (14 December 2026, Matej): Kaplan–Meier of the launchpad's tokens that ever had a real market,
       * 0–100; the token's dot sits at its age, or at the curve's end when it is older */
      curve: curve.everAlivePct > 0 ? lastShownPoints(curve).map((p): FatePoint => ({ hours: p.hours, pct: Math.min(1, p.survival / (curve.everAlivePct / 100)) })) : [],
      sample: { launches: curve.pools, everAlive: curve.everK ?? null },
    };
  }

  /* no launchpad curve to place it on (an unsampled launchpad, or no launch pool among its top pools) */
  const text = lp ? `We have no ${name} tokens observed long enough for a curve yet.`
    : NO_LAUNCHPAD_TEXT;
  const big = gf ? `Graduated to ${gf.to}${gf.day ? ` · ${gf.day}` : ""}` : survivor ? `Survivor · ${ageWords}` : lp ? `No ${name} curve yet` : NO_LAUNCHPAD_TITLE;
  return {
    state: survivor ? "SURVIVOR" as const : "ALIVE" as const, view: "none" as const, ...common,
    headline: { big, text: gf ? gf.line : text, share: `$SYM: ${big.replace(" · ", ", ")}. ${gf ? gf.line : text}` } satisfies Headline,
    oldestDays, oldestPoolAt: age === null ? launch.oldestAt : null, lived7d,
  };
}
export type Fate = ReturnType<typeof fate>;

/** No launch to place (15 December 2026, Matej): the title, sentence and "i" of a token whose first pool is on no
 * launchpad we sample */
export const NO_LAUNCHPAD_TITLE = "Not from a launchpad we track";
export const NO_LAUNCHPAD_TEXT = "Its first pool isn't on one of the six launchpads we sample (or CoinGecko no longer lists it), so there's no launch curve to compare it with.";
export const NO_LAUNCHPAD_INFO = "We take a token's launch to be the oldest of the pools CoinGecko lists for it. This happens when that pool is not on pump.fun, Meteora DBC, Bags, Raydium LaunchLab, LetsBonk or Moonit: the token was made on another launchpad or straight on a DEX (Raydium, Orca, Meteora …), or its launch pool is no longer among the pools CoinGecko lists, so the oldest one left is a later pool.";
