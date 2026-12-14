import { backing, bestOf, enoughAlive, MIN_ALIVE } from "../../lib/core/best.ts";
import { dayOf, pcOf, planPicks, type Insight, type Picks } from "../../lib/core/insight.ts";
import { LOTTERY_RULE, TRAIT_RULE, traitCompare } from "../../lib/core/odds.ts";
import { launchpadName } from "../../lib/launchpads.ts";
import { DEFINITIONS, type Definition } from "./definitions.ts";
import { openDb, type Store } from "./db.ts";
import { etfPanel } from "./etf-panel.ts";
import { graduationFacts, neverAlive, pumpConditional, wilson } from "./insights.ts";
import { lifetime } from "./lifetimes.ts";
import { DAY_LATER_HOURS, realMarketFrom, tradedMinutes, defLabel } from "../../lib/core/survival-rules.ts";
import { chasing, chasingInputs, doublesAtGraduation } from "./chasing.ts";
import { graduationSecond, migratedPools } from "./graduation-second.ts";
import { fmtLiquidity, liquidityByLaunchpad, type GraduateLiquidity } from "../../lib/core/liquidity.ts";
import { chiSquare, degenComponents, funnel, heatmap, killZone, LAUNCH_PADS, LAUNCHPADS, launchCurve, load, lottery, themes, weightedCurve, weightedCurves, type Pool } from "./workspace.ts";
import { isLaunch, launchWindows, weightedShare, windowKey } from "./weights.ts";
import { parseSpan } from "./windows.ts";
import { launchDays, type LaunchWindowRow } from "../../lib/core/launch-days.ts";
import { lastMonday } from "../../lib/core/week.ts";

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

/** Each window's from–to (windowSpans), set once per cache run before the payloads are written. */
let spansNow = new Map<string, { from: string; to: string } | null>();

/**
 * The windows behind "Today's sample" (Overview, Market, Highlights, and the day Weekly ends on; 8 December 2026, Matej): every daily and catch-up window that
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

/**
 * Insight candidates (Matej, 8 December 2026), each a sentence made of computed numbers and only when it passes its own
 * rule; lib/core/insight.ts picks one a day. `n` goes into the shared post, `note` into the card's "i". Comparisons say
 * both shares with their counts (never a bare ratio) and that they are a correlation, not a cause.
 */
type HighlightsOut = Awaited<ReturnType<typeof highlights>>;
function insights(pools: Pool[], definition: Definition, grad: Awaited<ReturnType<typeof graduationFacts>>, liquidity: GraduateLiquidity[], chase: Awaited<ReturnType<typeof chasingInputs>>, hl: HighlightsOut) {
  const out: Insight[] = [];
  const def = definition.name;
  const big = (v: number) => Math.round(v).toLocaleString("en-US");
  const CORRELATION = "A correlation, not a cause.";
  /* 1 pump.fun never alive (tokens read at 24 h or older, plain count) */
  const pump = neverAlive(pools, definition).find((r) => r.launchpad === "pump-fun");
  if (pump && pump.pools >= TRAIT_RULE.minBand) out.push({ id: "never-alive", highlight: `${Math.round(pump.pct)}%`, text: "of new pump.fun tokens never get a real market", n: `n=${big(pump.pools)}`, note: `${defLabel(def)} definition; pump.fun tokens read at 24 h or older, ${big(pump.never)} of n=${big(pump.pools)} never alive`, link: "/survival" });
  /* 2 alive at 24 h if alive at 1 h: new launches (no PumpSwap), weighted; null under MIN_ALIVE alive at 24 h */
  const kz = killZone(pools, definition, LAUNCH_PADS);
  const c1 = kz.conditional24h.find((c) => c.x === 1);
  if (c1 && c1.p24GivenX !== null && kz.p24 !== null) out.push({ id: "first-hour", highlight: `${(c1.p24GivenX * 100).toFixed(1)}%`, text: "of new tokens still alive at 1 h are alive at 24 h", n: `${big(c1.atRiskAtX)} alive at 1 h of n=${big(kz.pools)}`, note: `against ${(kz.p24 * 100).toFixed(1)}% of all new tokens from launch; ${defLabel(def)} definition, weighted by launches, ${big(c1.atRiskAtX)} alive at 1 h of n=${big(kz.pools)} sampled`, link: "/survival" });
  /* 3 median lifetime among the ever alive */
  const median = kz.deathQuartilesAmongAlive[1];
  if (median !== null) out.push({ id: "median-life", highlight: median < 1 ? `${Math.round(median * 60)} min` : `${median.toFixed(1)} h`, text: "is the median lifetime of a new token that ever had a real market", n: `n=${big(kz.everAlive)} ever alive`, note: `Kaplan–Meier, tokens still alive count as alive; ${defLabel(def)} definition, weighted by launches, ${big(kz.everAlive)} ever alive of n=${big(kz.pools)} sampled`, link: "/survival" });
  /* 4 Meteora DBC graduations within an hour */
  const q = liquidityByLaunchpad(liquidity);
  const dbc = grad.find((g) => g.launchpad === "meteora-dbc");
  if (dbc && dbc.graduated >= TRAIT_RULE.minBand) out.push({ id: "instant-graduation", highlight: `${Math.round(dbc.within60min.pct)}%`, text: "of Meteora DBC graduations happen within an hour of launch", n: `n=${big(dbc.graduated)} graduations`, note: q["meteora-dbc"] && q["meteora-dbc"].median !== null ? `n=${big(dbc.graduated)} graduations; the new pool's median liquidity after graduation is ${fmtLiquidity(q["meteora-dbc"].median)} (n=${big(q["meteora-dbc"].known)} with a known liquidity)` : `n=${big(dbc.graduated)} graduations`, link: "/launchpads" });
  /* 5 ever alive, new launches, weighted */
  const curve = launchCurve(pools, definition);
  const launches = pools.filter((p) => isLaunch(p.launchpad)).length;
  if (kz.everAlive >= MIN_ALIVE) out.push({ id: "ever-alive", highlight: `${curve.everAlivePct.toFixed(1)}%`, text: "of new Solana tokens ever had a real market", n: `${big(kz.everAlive)} of n=${big(launches)}`, note: `${defLabel(def)} definition, weighted by launches, PumpSwap left out; ${big(kz.everAlive)} of n=${big(launches)} sampled`, link: "/survival" });
  /* 6 pump.fun graduation (status read at 24 h or older, weighted) */
  const pg = pumpConditional(pools, definition).pGraduate;
  if (pg.graduated >= MIN_ALIVE) out.push({ id: "pump-graduation", highlight: `${pg.pct.toFixed(1)}%`, text: "of pump.fun launches graduate", n: `${big(pg.graduated)} of n=${big(pg.eligible)}`, note: `${big(pg.graduated)} of n=${big(pg.eligible)} pump.fun launches whose status was read at 24 h or older, 95% CI ${pg.low.toFixed(1)}–${pg.high.toFixed(1)}%, weighted by launches`, link: "/launchpads" });
  /* 7 lottery 2×, new launches, weighted; a "1 in N" from LOTTERY_RULE.minHitsForPoint tokens */
  const r2 = lottery(pools, LAUNCH_PADS, chase.graduatedAt).reached.find((r) => r.multiple === 2);
  if (r2 && r2.oneIn !== null && r2.k >= LOTTERY_RULE.minHitsForPoint) out.push({ id: "lottery-2x", highlight: `1 in ${big(r2.oneIn)}`, text: "new tokens doubled from their price at minutes 5–15 (before graduation)", n: `${big(r2.k)} tokens of n=${big(r2.n)} measured`, note: `weighted by launches; ${big(r2.k)} tokens of n=${big(r2.n)} measured, 95% CI 1 in ${big(r2.oneInHigh ?? r2.oneIn)}–${big(r2.oneInLow ?? r2.oneIn)}`, link: "/odds" });
  /* 8 launchpad of the day (best-launchpad rule, Highlights) */
  const lp = hl.launchpadOfDay;
  if (lp) out.push({ id: "launchpad-of-day", highlight: `${lp.pct.toFixed(1)}%`, text: `of ${launchpadName(lp.launchpad)} tokens in today's sample were still alive at 1 h, the best of any launchpad`, n: `${big(lp.k)} of n=${big(lp.n)}`, note: `${defLabel(def)} definition; ${big(lp.k)} of n=${big(lp.n)}, 95% CI ${lp.low.toFixed(0)}–${lp.high.toFixed(0)}%; every capture window of the last ~24 h; named under the best-launchpad rule`, link: "/highlights" });
  /* 9–10 traits on pump.fun (TRAIT_RULE): GT Score with a valid gap; early trading with the better band at 5 alive */
  const tr = traits(pools, definition, ["pump-fun"]);
  const gt = traitCompare(tr.traits.find((t) => t.id === "gt")!.bands, "ever");
  const gtPhrase = (label: string) => (label === "Under 40" ? "under 40" : `of ${label}`);
  if (gt.gap !== null && gt.best && gt.worst) out.push({ id: "gt-score", highlight: pcOf(gt.best.pct ?? 0), text: `of pump.fun tokens with a GT Score ${gtPhrase(gt.best.label)} were ever alive, against ${pcOf(gt.worst.pct ?? 0)} ${gtPhrase(gt.worst.label)}`, n: `${big(gt.best.k)} of n=${big(gt.best.n)} against ${big(gt.worst.k)} of n=${big(gt.worst.n)}`, note: `${defLabel(def)} definition; GT Score at launch, Token Info read within 24 h of launch; ${big(gt.best.k)} of n=${big(gt.best.n)} against ${big(gt.worst.k)} of n=${big(gt.worst.n)}. ${CORRELATION}`, link: "/odds" });
  const early = traitCompare(tr.traits.find((t) => t.id === "early")!.bands, "ever");
  const minutes = (label: string) => label.replace(" min", "");
  if (early.best && early.worst && early.bestAlive >= TRAIT_RULE.minBestAlive && (early.best.pct ?? 0) > (early.worst.pct ?? 0)) {
    const against = early.gap !== null ? `${pcOf(early.worst.pct ?? 0)} with ${minutes(early.worst.label)}` : `${big(early.worst.k)} of ${big(early.worst.n)} with ${minutes(early.worst.label)}`;
    out.push({ id: "early-trading", highlight: pcOf(early.best.pct ?? 0), text: `of pump.fun tokens trading in ${minutes(early.best.label)} of their first 15 minutes were alive a day later, against ${against}`, n: `${big(early.best.k)} of n=${big(early.best.n)} against ${big(early.worst.k)} of n=${big(early.worst.n)}`, note: `${defLabel(def)} definition; alive a day later = a real market at 25 h or later; ${big(early.best.k)} of n=${big(early.best.n)} against ${big(early.worst.k)} of n=${big(early.worst.n)}. ${CORRELATION}`, link: "/odds" });
  }
  /* 11 Bags graduates' new pools */
  const bags = q["bags-fm"];
  if (bags && bags.median !== null && bags.known >= TRAIT_RULE.minBand) out.push({ id: "bags-liquidity", highlight: fmtLiquidity(bags.median), text: "is the median liquidity of a Bags graduate's new pool", n: `n=${big(bags.known)} graduates`, note: `liquidity of the pool each Bags graduate moved into, at our latest read; n=${big(bags.known)} graduates with a known liquidity`, link: "/launchpads" });
  /* 12 chasing the pump on pump.fun: 2–5× against under 1×, both bands TRAIT_RULE.minBand tokens and minBestAlive doubles */
  const ch = chasing(pools, chase, ["pump-fun"]);
  const up = ch.bands.find((b) => b.label === "2–5×"), down = ch.bands.find((b) => b.label === "Under 1×");
  if (up && down && up.n >= TRAIT_RULE.minBand && down.n >= TRAIT_RULE.minBand && up.k >= TRAIT_RULE.minBestAlive && down.k >= TRAIT_RULE.minBestAlive) out.push({ id: "chasing", highlight: pcOf(up.pct ?? 0), text: `of pump.fun tokens already up 2–5× when you could buy doubled again on the curve, against ${pcOf(down.pct ?? 0)} below their first price`, n: `${big(up.k)} of n=${big(up.n)} against ${big(down.k)} of n=${big(down.n)}`, note: `entry = price at minutes 5–15 against the first trade; doubled while still on the launch curve; ${big(up.k)} of n=${big(up.n)} against ${big(down.k)} of n=${big(down.n)}. ${CORRELATION}`, link: "/odds" });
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
/**
 * Token report start page (Matej, 8 December 2026): the newest tokens of today's sample (every capture window of the
 * last ~24 h, launchpads only, each token and each symbol once), with their status at our last read under the
 * definition; and two starting points: the newest sampled pump.fun token and the newest sampled pump.fun token whose
 * curve completed (graduated). No calls: the page reads this and counts the age from launch to now.
 */
async function tokenStart(db: Store, all: Pool[], definition: Definition) {
  const rows = await db.all<{ address: string; token_address: string | null; token_image: string | null }>("SELECT address, token_address, token_image FROM pools");
  const facts = new Map(rows.map((r) => [r.address, r]));
  const card = (p: Pool) => {
    const l = lifetime(p.minutes, p.createdAt, p.observedAt, definition);
    return {
      address: facts.get(p.address)?.token_address ?? null, image: facts.get(p.address)?.token_image ?? null,
      symbol: (p.name ?? "").split(" / ")[0].trim(), launchpad: p.launchpad, createdAt: p.created_at, readAt: new Date(p.observedAt * 1000).toISOString(),
      status: l.censored ? "alive" : l.everAlive ? "dead" : "never", lifetimeHours: l.censored ? null : l.everAlive ? l.hours : null,
      graduated: p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address),
    };
  };
  const launches = all.filter((p) => isLaunch(p.launchpad) && (p.capture_kind === "daily" || p.capture_kind === "catchup") && facts.get(p.address)?.token_address)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const today = (recentWindows(all)?.cohort ?? []).filter((p) => facts.get(p.address)?.token_address).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const seen = new Set<string>();
  const cards = today.filter((p) => {
    const sym = (p.name ?? "").split(" / ")[0].trim().toUpperCase(), tok = facts.get(p.address)!.token_address!;
    if (seen.has(tok) || seen.has(sym)) return false;
    seen.add(tok); seen.add(sym);
    return true;
  }).slice(0, 12).map(card);
  /* not graduated, so "fresh" and "graduated" are two different tokens (14 December 2026) */
  const fresh = launches.find((p) => p.launchpad === "pump-fun" && !(p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address)));
  const grad = launches.find((p) => p.launchpad === "pump-fun" && (p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address)));
  /* "Try one" by state (14 December 2026, Matej): alive and dead tokens of today's sample by this definition, launches
   * that did not graduate, newest first, each token once; the page offers the first one CoinGecko still lists a pool for */
  const done = new Set<string>();
  const states = today.filter((p) => !(p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address))).map(card).filter((c) => c.address && !done.has(c.address) && done.add(c.address));
  return { cards, fresh: fresh ? card(fresh) : null, graduated: grad ? card(grad) : null, alive: states.filter((c) => c.status === "alive").slice(0, 10), dead: states.filter((c) => c.status === "dead").slice(0, 10) };
}

async function highlights(db: Store, all: Pool[], definition: Definition) {
  /* New launches only: a PumpSwap pool's clock starts at graduation, so it is not a launch story */
  const pools = all.filter((p) => isLaunch(p.launchpad));
  /* the same windows as Today's sample: every capture window of the last ~24 h (8 December 2026) */
  const latest = recentWindows(all);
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
    cohortSize: cohort.length, windowEnd: latest?.end ?? null, windowHours: latest?.hours ?? null,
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
/** Logo and token address of each sampled pool (Token Info at capture; logos.ts fills older ones), for named tokens. */
type TokenFacts = Map<string, { token: string | null; image: string | null }>;

function week(pools: Pool[], definition: Definition, from: number, to: number, graduatedAt: Map<string, number>, facts: TokenFacts = new Map(), launchRows: LaunchWindowRow[] = []) {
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
  /* Weekly report redesign (8 December 2026). Per launchpad: alive at 24 h among this week's tokens (KM point, only
   * with MIN_ALIVE alive at 24 h), and of the 24 h survivors in the whole sample (this week's tokens are not 7 days old
   * yet), how many were alive at day 7: plain k of n, shown only with MIN_ALIVE alive at day 7. */
  const survivors = LAUNCH_PADS.filter((lp) => g.some((p) => p.launchpad === lp)).map((launchpad) => {
    const wc = weightedCurve(launchpad, definition, g.filter((p) => p.launchpad === launchpad));
    const all = weightedCurve(launchpad, definition, pools.filter((p) => p.launchpad === launchpad));
    const p24 = wc.points.find((x) => x.hours === 24);
    const kn = all.pairs[24]?.[168] ?? null;
    return {
      launchpad, sampled: wc.pools,
      alive24: p24 ? { pct: p24.survival * 100, alive: wc.aliveByHour[24] ?? 0 } : null, alive24SoFar: wc.aliveByHour[24] ?? 0,
      day7: kn ? { k: kn[0], n: kn[1], pct: kn[1] ? (kn[0] / kn[1]) * 100 : null, shown: enoughAlive(kn[0]) } : null,
    };
  });
  /* Lifespans of the week: the longest lifetime among the week's tokens that ever had a real market (still alive:
   * its age at the last read), and the fastest observed death (a death under the measurement floor cannot be seen) */
  const everAlive = g.filter((p) => lives.get(p.address)!.everAlive);
  const named = (p: Pool) => ({ pool: p.address, address: facts.get(p.address)?.token ?? null, image: facts.get(p.address)?.image ?? null, symbol: (p.name ?? "").split(" / ")[0], launchpad: p.launchpad, createdAt: p.created_at, hours: lives.get(p.address)!.hours, alive: lives.get(p.address)!.censored, graduated: p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address) });
  const longest = [...everAlive].sort((a, b) => lives.get(b.address)!.hours - lives.get(a.address)!.hours || (a.address < b.address ? -1 : 1))[0];
  const fastest = everAlive.filter((p) => !lives.get(p.address)!.censored).sort((a, b) => lives.get(a.address)!.hours - lives.get(b.address)!.hours || (a.address < b.address ? -1 : 1))[0];
  return {
    from: new Date(from * 1000).toISOString(), to: new Date(to * 1000).toISOString(),
    /* the days of the week the daily capture covered (whole days of covered hours) */
    /* captured days: the days the "Launches per day" chart fills, i.e. a capture window dated by its middle (lib/core/launch-days.ts,
     * 8 December 2026: one count on the Weekly report, its chart and the Overview card) */
    capturedHours: coveredHours(pools, from, to),
    capturedDays: launchDays(launchRows, { from: new Date(from * 1000).toISOString(), to: new Date(to * 1000).toISOString() }).filter((x) => x.launches !== null).length,
    sampled: g.length, daily: g.length ? g.filter((p) => p.capture_kind === "daily").length / g.length : 0,
    everAlive: { k: ever.k, n: ever.n, pct: ever.pct, low: ever.low, high: ever.high },
    /* shown: at least MIN_ALIVE tokens alive at 1 h (lib/core/best.ts) */
    alive1h: { k: alive1h.k, n: alive1h.n, pct: alive1h.pct, low: alive1h.low, high: alive1h.high, shown: enoughAlive(alive1h.k) },
    /* median lifetime among ever alive (weighted Kaplan–Meier), as on Survival */
    medianLifeHours: curve.medianAliveHours, deaths: kz.deathsObserved,
    bestLaunchpad: best, bestWhy, launchpads: byLp,
    lottery: { measured: lot.measured, reached: lot.reached },
    survivors,
    killZone: { floorMinutes: kz.floorMinutes, deathsObserved: kz.deathsObserved, histogram: kz.histogram },
    lifespans: { longest: longest ? named(longest) : null, fastest: fastest ? named(fastest) : null, everAlive: everAlive.length, floorMinutes: definition.minTrades },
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
    const list = insights(pools, definition, grad, liquidity, chase, await highlights(db, pools, definition));
    await write(db, `overview:${def}`, {
      computedAt, definition: def,
      cohort: latestCohort(pools, definition),
      insights: list,
    });
    /* Insight of the day (8 December 2026): today's and tomorrow's pick (UTC) are stored once and never changed, so every
     * visitor sees the same one all day; picks older than 30 days are dropped */
    {
      const key = `insight-picks:${def}`;
      const row = await db.get<{ payload: string }>("SELECT payload FROM workspace_cache WHERE key = ?", [key]);
      const stored: Picks = row ? (JSON.parse(row.payload).picks ?? {}) : {};
      const now = Date.now();
      const picks = planPicks(list.map((i) => i.id), stored, [dayOf(now), dayOf(now + 86_400_000)]);
      const keep = dayOf(now - 30 * 86_400_000);
      await write(db, key, { computedAt, definition: def, picks: Object.fromEntries(Object.entries(picks).filter(([d]) => d >= keep).sort()) });
      /* the run's log lists every valid candidate and the picks (numbers only, nothing secret) */
      console.log(`insights ${def}: ${list.map((i) => `[${i.id}] ${i.highlight} ${i.text} (${i.n})`).join(" | ")}; picks ${dayOf(now)} ${picks[dayOf(now)] ?? "none"}, ${dayOf(now + 86_400_000)} ${picks[dayOf(now + 86_400_000)] ?? "none"}`);
    }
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
    await write(db, `token-start:${definition.name}`, { computedAt, definition: definition.name, ...(await tokenStart(db, pools, definition)) });
    await write(db, `league:${definition.name}`, { computedAt, definition: definition.name, ...(await league(db, pools, definition, liquidity)), pump: pumpConditional(pools, definition) });
  }
  /* Weekly report: the last closed calendar week, Monday to Sunday (UTC), before the day of the latest daily capture,
   * and the week before it (12 December 2026, Matej: before, the 7 closed days before that day; only the choice of days
   * changed). The page reads the market at the same end (00:00 UTC of the Monday after), so every number in the report
   * ends on the same day. */
  {
    /* the day the newest capture window ends (the windows of Today's sample, 8 December 2026); every window in the week counts */
    const recent = recentWindows(pools);
    const lw = launchWindows(pools), lspans = await windowSpans(db, pools, lw);
    const launchRows: LaunchWindowRow[] = lw.map((w) => ({ window: w.key, launches: w.launches, sampled: w.sampled, ...(lspans.get(w.key) ?? {}), byLaunchpad: w.byLaunchpad }));
    const ref = recent ? Date.parse(recent.end) : Date.now();
    const end = lastMonday(ref);
    const rows = await db.all<{ address: string; token_address: string | null; token_image: string | null }>("SELECT address, token_address, token_image FROM pools");
    const facts: TokenFacts = new Map(rows.map((x) => [x.address, { token: x.token_address, image: x.token_image }]));
    for (const definition of Object.values(DEFINITIONS)) {
      await write(db, `weekly:${definition.name}`, { computedAt, definition: definition.name, current: week(pools, definition, end - 7 * 86_400, end, chase.graduatedAt, facts, launchRows), previous: week(pools, definition, end - 14 * 86_400, end - 7 * 86_400, chase.graduatedAt, facts, launchRows) });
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
