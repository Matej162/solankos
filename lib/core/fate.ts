import { MIN_ALIVE } from "./best";
import { per100 } from "./odds";
import { CURVE_HOURS, gridHourAt, gridLabel, type Pairs, type Plain } from "./outlook";
import { dexName } from "./pools";
import type { HalfLife } from "./token-metrics";
import type { TraitRow } from "./token-traits";

/**
 * Token report v3, "fate" (13 December 2026, Matej): one function that gives a token's state and every number for the
 * top of the report, with no UI. Only what the report already reads and the curves and results of Odds; methodology
 * frozen, no new call. Counts are written as on Odds (per100: "24 in 100", "about 1 in 70", "3 of 41" under 5).
 *
 *   ALIVE_YOUNG   alive, launched on a launchpad we sample, not graduated, within its launchpad's curve (the grid hour at
 *                 its age is one the curve still shows, 5+ tokens alive there, and under 7 days)
 *   DEAD          had a real market and lost it
 *   NEVER_ALIVE   never had a real market
 *   GRADUATED     left its launchpad's curve for a new pool (pump.fun → PumpSwap; Meteora DBC → DAMM v2 …), whatever
 *                 its status (the status is in the result)
 *   ESTABLISHED   alive, and older than the curves reach, or not a new launch we can place (its launch pool is not among
 *                 its top pools, as BONK)
 *
 * Order: GRADUATED, then NEVER_ALIVE, DEAD, ALIVE_YOUNG, ESTABLISHED. A dead or never alive token is never "outside our
 * curves": with a known launchpad its numbers come from that launchpad's curve at any age.
 */
export type FateState = "ALIVE_YOUNG" | "DEAD" | "NEVER_ALIVE" | "GRADUATED" | "ESTABLISHED";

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
  };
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
  const from = gridHourAt(ageHours);
  const shown = curve.points.filter((p) => p.atRisk >= MIN_ALIVE).sort((a, b) => a.hours - b.hours);
  const a = shown.find((p) => p.hours === from);
  if (!a || a.survival <= 0) return { kind: "tooFew", from, text: `Fewer than ${MIN_ALIVE} tokens were still alive at ${gridLabel(from)}, too few to say.` };
  let prev = a;
  for (const p of shown.filter((x) => x.hours > from)) {
    const r = p.survival / a.survival;
    if (r <= 0.5) {
      const r0 = prev.survival / a.survival;
      const approx = prev.hours + ((r0 - 0.5) / (r0 - r || 1)) * (p.hours - prev.hours) - from;
      return { kind: "within", from, at: p.hours, after: p.hours - from, approx, text: `Half of the tokens alive at ${gridLabel(from)} were dead within ~${aboutHours(Math.max(approx, 1 / 60))}.` };
    }
    prev = p;
  }
  const last = shown.at(-1)!;
  const still = last.survival / a.survival;
  return { kind: "notReached", from, lastShown: last.hours, after: last.hours - from, stillAlive: still, text: last.hours === from
    ? `Fewer than ${MIN_ALIVE} tokens were observed alive past ${gridLabel(from)}, so we can't say yet how fast they died.`
    : `More than half of the tokens alive at ${gridLabel(from)} were still alive at ${gridLabel(last.hours)} (${Math.round(still * 100)} in 100), the last age with ${MIN_ALIVE}+ alive.` };
}

/** Of the launchpad's tokens alive at A, alive at the first grid hour at least a day later (plain k of n; outlook.ts). */
function dayLater(curve: FateCurve, ageHours: number, name: string) {
  const from = gridHourAt(ageHours), to = CURVE_HOURS.find((h) => h >= from + 24) ?? null;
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

export function fate(x: FateInput) {
  const { launch, status, curve } = x;
  const lp = launch.known ? launch.launchpad : null;
  const statusWord = status.alive ? "alive" as const : status.everAlive ? "dead" as const : "never" as const;
  const base = { launchpad: lp, status: statusWord, ageHours: launch.known ? launch.ageHours : null };
  const name = lp ? dexName(lp) : "";

  if (x.graduation) {
    const g = x.graduation, m = x.graduates;
    const median = m && m.known >= MIN_GRADUATES ? m.median : null;
    const after = x.afterGraduation && x.afterGraduation.measured >= MIN_AFTER ? x.afterGraduation : null;
    const reach = (mult: number) => { const r = after?.reached.find((y) => y.multiple === mult); return r ? count(r.k, r.n) : null; };
    const graduated = curve?.everGraduated !== undefined && curve.pools ? count(curve.everGraduated, curve.pools) : null;
    const gName = dexName(g.launchpad), to = g.newPoolDex ? dexName(g.newPoolDex) : "a new pool";
    const doubled = reach(2), tenX = reach(10);
    const day = g.at !== null ? new Date(g.at * 1000).toUTCString().slice(5, 11).replace(/^0/, "") : null;
    const text = after && doubled
      ? `Of ${gName} graduates in our sample, ${doubled.text} doubled from their first price on the new pool; ${tenX && tenX.k ? `${tenX.text} reached 10×` : `none${tenX ? ` of ${tenX.n.toLocaleString("en-US")}` : ""} reached 10×`}.`
      : `Fewer than ${MIN_AFTER} ${gName} graduates were measured after graduation in our sample so far.`;
    return {
      state: "GRADUATED" as const, ...base, launchpad: g.launchpad,
      headline: { big: `Graduated to ${to}${day ? ` · ${day}` : ""}`, text, share: `$SYM graduated to ${to}. ${text}` } satisfies Headline,
      graduatedAt: g.at, hoursSinceGraduation: g.at !== null ? launch.createdAt <= g.at ? launch.ageHours - (g.at - launch.createdAt) / 3600 : launch.ageHours : null,
      /** launches of this launchpad in our sample that graduated */
      graduatedShare: graduated,
      /** graduates that doubled / reached 10× from their first price on the new pool (Odds); null under MIN_AFTER */
      afterGraduation: after ? { measured: after.measured, doubled: reach(2), tenX: reach(10) } : null,
      liquidity: { newPool: g.newPool, newPoolDex: g.newPoolDex, usd: g.liquidity, median, graduates: m?.known ?? 0, ratio: g.liquidity !== null && median ? g.liquidity / median : null },
    };
  }

  if (!status.everAlive) {
    /* never alive, as on the cohort card: 100 − the curve's (weighted) ever-alive share; the count from everK */
    const never = lp && curve && curve.pools ? count(curve.pools - (curve.everK ?? Math.round((curve.pools * curve.everAlivePct) / 100)), curve.pools, 100 - curve.everAlivePct) : null;
    const text = never ? `Like ${never.text} ${name} launches in our sample.` : "Its launch pool is not among its top pools, so there is no launchpad to compare it with.";
    return { state: "NEVER_ALIVE" as const, ...base, neverAlive: never, text: never ? `Like ${never.text} sampled tokens of its launchpad, it never had a real market.` : null,
      headline: { big: "Never had a real market", text, share: never ? `$SYM never had a real market, like ${never.text} ${name} launches in our sample.` : "$SYM never had a real market." } satisfies Headline };
  }

  if (!status.alive) {
    /* the largest grid hour not after its age at death, as the page (lib/server/token.ts cohortAtDeath), from 1 h;
     * plain counts of all tokens read that long: never alive ones are in n and never in k, so they count as dead by then.
     * With fewer than 5 tokens alive there, none (the curve rule). */
    const at = Math.min(168, gridHourAt(Math.max(1, status.lifetimeHours)));
    const kn = lp && curve ? plainAt(curve.plain, at) : null;
    const dead = kn && kn.k >= MIN_ALIVE ? count(kn.n - kn.k, kn.n) : null;
    const big = lp ? `Died at ${hoursText(status.lifetimeHours)}` : "Dead";
    const sub = dead ? `${cap(dead.text)} ${name} launches were dead by ${gridLabel(at)} too.`
      : lp ? `Fewer than ${MIN_ALIVE} ${name} tokens were still alive at ${gridLabel(at)}, too few to compare.` : "Its launch pool is not among its top pools, so there is no launchpad curve to place it on.";
    /* the curve to draw: every grid hour with 5+ alive, plain counts of all launches */
    const drawn: FatePoint[] = [];
    if (lp && curve?.plain) for (const h of CURVE_HOURS) { const kn = curve.plain[h]; if (kn && kn[1] > 0 && kn[0] >= MIN_ALIVE) drawn.push({ hours: h, pct: kn[0] / kn[1], k: kn[0], n: kn[1] }); }
    return { state: "DEAD" as const, ...base, diedAtHours: status.lifetimeHours, atGridHour: at, deadByThen: dead, neverAliveCounted: "as dead" as const,
      text: dead ? `It died at ${hoursText(status.lifetimeHours)}; ${dead.text} sampled tokens of its launchpad were dead by ${gridLabel(at)} too.` : null,
      headline: { big, text: sub, share: lp ? `$SYM died at ${hoursText(status.lifetimeHours)}. ${sub}` : `$SYM is dead. ${sub}` } satisfies Headline,
      curve: drawn };
  }

  const lastShown = curve?.points.filter((p) => p.atRisk >= MIN_ALIVE).at(-1)?.hours ?? -1;
  if (lp && curve && launch.ageHours < 168 && gridHourAt(launch.ageHours) <= lastShown) {
    const dl = dayLater(curve, launch.ageHours, name);
    const ever = curve.everAlivePct / 100;
    return {
      state: "ALIVE_YOUNG" as const, ...base, gridHour: gridHourAt(launch.ageHours),
      headline: { big: dl.count ? dl.count.text : "Too few yet", text: dl.text, share: `$SYM is alive at ${hoursText(launch.ageHours)}. ${dl.text}` } satisfies Headline,
      /* Kaplan–Meier of the launchpad's tokens that ever had a real market (survival / ever-alive share), 5+ alive */
      curve: ever > 0 ? lastShownPoints(curve).map((p): FatePoint => ({ hours: p.hours, pct: Math.min(1, p.survival / ever) })) : [],
      /** the curve's sample: launches and those that ever had a real market */
      sample: { launches: curve.pools, everAlive: curve.everK ?? null },
      dayLater: dl,
      halfLifeLeft: remainingHalfLife(curve, launch.ageHours),
      traits: lp === x.traitsLaunchpad ? x.traits : [],
      traitsNote: lp === x.traitsLaunchpad ? null : `Odds measures launch traits on ${dexName(x.traitsLaunchpad)} tokens only.`,
      signals: liveSignals(x.signals),
    };
  }

  /* older than the curves, or no launch we can place: how few new tokens live a week */
  const week = plainAt(x.allPlain, 168);
  const lived7d = week ? count(week.k, week.n) : null;
  /* olderThanCurves: 7 days or more; pastCurveEnd: younger, but its launchpad's curve stops earlier (fewer than 5 alive
   * at its age); noCurve: a launchpad with no curve points yet; notNewLaunch: launch pool not among its top pools */
  const reason = !lp ? "notNewLaunch" as const : launch.ageHours >= 168 ? "olderThanCurves" as const : lastShown >= 0 ? "pastCurveEnd" as const : "noCurve" as const;
  /* the oldest top pool's age is a floor: the token may have traded earlier in pools CoinGecko no longer lists */
  const now = launch.createdAt + launch.ageHours * 3600;
  const oldestDays = Math.floor((now - launch.oldestAt) / 86_400);
  /* no age in the big line: the oldest top pool often carries a re-index date, so its age is only a floor (in the bars) */
  const big = reason === "notNewLaunch" ? "Established token"
    : reason === "olderThanCurves" ? `Older than our curves · ${hoursText(launch.ageHours)}`
      : reason === "pastCurveEnd" ? `Past the end of its curve · ${hoursText(launch.ageHours)}` : `No ${name} curve yet`;
  const lead = reason === "pastCurveEnd" ? `Fewer than ${MIN_ALIVE} ${name} tokens in our sample were still alive at ${gridLabel(gridHourAt(launch.ageHours))}, so the curve stops before its age.`
    : reason === "noCurve" ? `We have no ${name} tokens observed long enough for a curve yet.` : "Our curves follow new launches.";
  const tail = lived7d ? `In our sample only ${lived7d.text} new tokens lived 7 days.` : "";
  return {
    state: "ESTABLISHED" as const, ...base, reason,
    headline: { big, text: `${lead} ${tail}`.trim(), share: `$SYM: ${big.replace(" · ", ", ")}. ${tail}`.trim() } satisfies Headline,
    /** whole days since the oldest top pool (a floor) */
    oldestDays,
    /** no age without a known launch: the oldest top pool's date instead */
    oldestPoolAt: lp ? null : launch.oldestAt,
    lived7d,
    text: lived7d ? `Only ${lived7d.text} new tokens in our sample lived 7 days.` : null,
    signals: liveSignals(x.signals),
  };
}
export type Fate = ReturnType<typeof fate>;
