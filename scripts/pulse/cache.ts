import { DEFINITIONS, type Definition } from "./definitions.ts";
import { openDb, type Store } from "./db.ts";
import { etfPanel } from "./etf-panel.ts";
import { graduationFacts, neverAlive, pumpConditional, wilson } from "./insights.ts";
import { lifetime } from "./lifetimes.ts";
import { curveOf, curvesByLaunchpad } from "./survival.ts";
import { chiSquare, degenComponents, funnel, heatmap, killZone, LAUNCHPADS, load, lottery, themes, type Pool } from "./workspace.ts";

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

/** The newest daily capture: pools created in the 24 h before it started. */
async function latestCohort(db: Store, pools: Pool[], definition: Definition) {
  const run = await db.get<{ started_at: string }>("SELECT started_at FROM runs WHERE job = 'capture' AND finished_at IS NOT NULL AND (note IS NULL OR note NOT LIKE 'dry%') ORDER BY started_at DESC LIMIT 1");
  if (!run) return null;
  const end = Date.parse(run.started_at) / 1000;
  const cohort = pools.filter((p) => p.capture_kind === "daily" && p.createdAt <= end && p.createdAt > end - 86_400);
  const eligible = cohort.filter((p) => p.observedAt - p.createdAt >= 3_600);
  const alive1h = eligible.filter((p) => lifetime(p.minutes, p.createdAt, p.observedAt, definition).hours > 1).length;
  const launchpads = [...new Set(cohort.map((p) => p.launchpad))];
  const launchesPerDay = launchpads.reduce((s, l) => s + Math.max(...cohort.filter((p) => p.launchpad === l).map((p) => (p.sample_pages_total ?? 0) * 20), cohort.filter((p) => p.launchpad === l).length), 0);
  return { windowEnd: run.started_at, sampled: cohort.length, eligible1h: eligible.length, alive1h, launchesPerDay };
}

/** Insight candidates, each a sentence made of computed numbers; the app shows one a day (rotation by date). */
function insights(pools: Pool[], definition: Definition, grad: Awaited<ReturnType<typeof graduationFacts>>) {
  const out: Array<{ id: string; highlight: string; text: string; note: string; link: string }> = [];
  const pump = neverAlive(pools, definition).find((r) => r.launchpad === "pump-fun");
  if (pump) out.push({ id: "never-alive", highlight: `${Math.round(pump.pct)}%`, text: "of new pump.fun tokens never trade a real day", note: `${definition.name} definition, sample n=${pump.pools}`, link: "/survival" });
  const kz = killZone(pools, definition, LAUNCHPADS);
  const c1 = kz.conditional24h.find((c) => c.x === 1);
  if (c1 && Number.isFinite(c1.times)) out.push({ id: "first-hour", highlight: `${c1.times.toFixed(1)}×`, text: "likelier to survive the day for a token that survives its first hour", note: `${(c1.p24GivenX * 100).toFixed(1)}% vs ${(kz.p24 * 100).toFixed(1)}%, ${definition.name}, sample n=${kz.pools}`, link: "/survival" });
  const median = kz.deathQuartilesAmongAlive[1];
  if (median !== null) out.push({ id: "median-death", highlight: median < 1 ? `${Math.round(median * 60)} min` : `${median.toFixed(1)} h`, text: "is the median lifetime of a new token that ever had a real market", note: `${definition.name} definition, ${kz.everAlive} ever alive of ${kz.pools} sampled`, link: "/survival" });
  const dbc = grad.find((g) => g.launchpad === "meteora-dbc");
  if (dbc && dbc.graduated) out.push({ id: "instant-graduation", highlight: `${Math.round(dbc.within60min.pct)}%`, text: "of Meteora DBC graduations happen within an hour of launch, and the new pool is left almost empty", note: `median liquidity after ${Math.round(dbc.newPoolLiquidity.median ?? 0)} $, sample n=${dbc.graduated}`, link: "/launchpads" });
  return out;
}

/**
 * Launch traits against survival, from Token Info read near birth (daily capture only: a backfill read days later
 * would see survivors' later state). Outcome: ever alive by the definition. Bands are fixed in advance; the page shows
 * the best and worst band with the gap, and says that traits correlate, not cause.
 */
function traits(pools: Pool[], definition: Definition) {
  const base = pools.filter((p) => p.capture_kind === "daily" && p.info_status === 200 && p.observedAt - p.createdAt >= 86_400);
  const alive = new Map(base.map((p) => [p.address, lifetime(p.minutes, p.createdAt, p.observedAt, definition).everAlive]));
  const band = (label: string, test: (p: Pool) => boolean) => {
    const group = base.filter(test);
    const k = group.filter((p) => alive.get(p.address)).length;
    return { label, k, n: group.length, ...wilson(k, group.length) };
  };
  const num = (v: number | null) => (v === null || v === undefined ? null : Number(v));
  const inRange = (v: number | null, lo: number, hi: number) => v !== null && v >= lo && v < hi;
  return {
    eligible: base.length,
    overall: band("all", () => true),
    traits: [
      { id: "top10", label: "Top-10 holder share", bands: [band("Under 30%", (p) => inRange(num(p.top10_pct), -1, 30)), band("30–60%", (p) => inRange(num(p.top10_pct), 30, 60.0001)), band("Over 60%", (p) => inRange(num(p.top10_pct), 60.0001, 1e9))] },
      { id: "dev", label: "Developer wallet share", bands: [band("0%", (p) => p.has_developer === 1 && num(p.dev_holding_pct) === 0), band("0–5%", (p) => inRange(num(p.dev_holding_pct), 1e-9, 5.0001)), band("Over 5%", (p) => inRange(num(p.dev_holding_pct), 5.0001, 1e9))] },
      { id: "gt", label: "GT Score at launch", bands: [band("Under 40", (p) => inRange(num(p.gt_score), -1, 40)), band("40–70", (p) => inRange(num(p.gt_score), 40, 70)), band("70 or higher", (p) => inRange(num(p.gt_score), 70, 1e9))] },
    ],
  };
}

/** Launch hour (UTC): share ever alive per hour, and a chi-square test of "the same in every hour". */
function launchHour(pools: Pool[], definition: Definition, launchpads: string[]) {
  const map = heatmap(pools, definition, launchpads);
  const hours = map.byHour.map((h) => ({ hour: h.hour, n: h.n ?? 0, k: h.ever ?? 0 }));
  const blocks = map.byBlock.map((b) => ({ block: b.block, n: b.n ?? 0, k: b.ever ?? 0 }));
  return { launchpads, pools: map.pools, hours, blocks, byHour: chiSquare(hours), byBlock: chiSquare(blocks) };
}

/** Highlights from our own sample (no claims we do not measure): the longest-living sampled token still alive, the
 * launchpad with the best 1 h survival in the latest daily sample (n >= 20), and the fastest death among tokens of
 * that sample that ever had a real market. */
async function highlights(db: Store, pools: Pool[], definition: Definition) {
  const run = await db.get<{ started_at: string }>("SELECT started_at FROM runs WHERE job = 'capture' AND finished_at IS NOT NULL AND (note IS NULL OR note NOT LIKE 'dry%') ORDER BY started_at DESC LIMIT 1");
  const tokens = new Map((await db.all<{ address: string; token_address: string }>("SELECT address, token_address FROM pools")).map((r) => [r.address, r.token_address]));
  const life = new Map(pools.map((p) => [p.address, lifetime(p.minutes, p.createdAt, p.observedAt, definition)]));
  const describe = (p: Pool) => ({ address: tokens.get(p.address) ?? null, symbol: (p.name ?? "").split(" / ")[0], launchpad: p.launchpad, createdAt: p.created_at, hours: life.get(p.address)!.hours, alive: life.get(p.address)!.censored });
  const alive = pools.filter((p) => life.get(p.address)!.censored).sort((a, b) => life.get(b.address)!.hours - life.get(a.address)!.hours);
  const end = run ? Date.parse(run.started_at) / 1000 : Date.now() / 1000;
  const cohort = pools.filter((p) => p.capture_kind === "daily" && p.createdAt <= end && p.createdAt > end - 86_400 && p.observedAt - p.createdAt >= 3_600);
  const byLp = [...new Set(cohort.map((p) => p.launchpad))].map((launchpad) => {
    const g = cohort.filter((p) => p.launchpad === launchpad);
    const k = g.filter((p) => life.get(p.address)!.hours > 1).length;
    return { launchpad, n: g.length, k, ...wilson(k, g.length) };
  }).filter((x) => x.n >= 20).sort((a, b) => b.pct - a.pct);
  const deaths = cohort.filter((p) => life.get(p.address)!.everAlive && !life.get(p.address)!.censored).sort((a, b) => life.get(a.address)!.hours - life.get(b.address)!.hours);
  /* Measurement floor (3 December 2026): trades are counted as traded minutes, so a token needs minTrades traded
   * minutes before it can count as alive, and no death before about minTrades minutes after launch is visible (faster
   * deaths count as never alive). The page shows the floor and how many deaths sit within 5 min of it. */
  const floorMinutes = definition.minTrades;
  const deathsAtFloor = deaths.filter((p) => life.get(p.address)!.hours * 60 < floorMinutes + 5).length;
  return {
    floorMinutes, deathsAtFloor,
    cohortSize: cohort.length, windowEnd: run?.started_at ?? null,
    longest: alive[0] ? describe(alive[0]) : null, stillAlive: alive.length, sampled: pools.length,
    launchpadOfDay: byLp[0] ?? null, launchpadRanking: byLp,
    fastestDeath: deaths[0] ? describe(deaths[0]) : null, deathsInCohort: deaths.length,
  };
}

/** League table by launchpad and the liquidity of each graduate's new pool (latest snapshot, else read at lookup). */
async function league(db: Store, pools: Pool[], definition: Definition) {
  const f = funnel(pools, definition);
  const curves = curvesByLaunchpad(pools, definition);
  const rows = f.map((r) => {
    const c = curves.find((x) => x.launchpad === r.launchpad);
    return { ...r, medianAliveHours: c?.medianAliveHours ?? null, everAlivePct: c?.everAlivePct ?? 0 };
  });
  const grads = await db.all<{ address: string; launchpad: string; reserve_usd: number | null; migrated_dex: string | null }>(
    "SELECT g.address, p.launchpad, g.reserve_usd, g.migrated_dex FROM graduations g JOIN pools p ON p.address = g.address WHERE p.launchpad != 'pumpswap'"
  );
  const latest = new Map<string, number>();
  for (const r of await db.all<{ address: string; reserve_usd: number | null }>("SELECT address, reserve_usd FROM snapshots WHERE source_pool IS NOT NULL AND source_pool != address AND missing = 0 ORDER BY day")) if (r.reserve_usd !== null) latest.set(r.address, Number(r.reserve_usd));
  const dots = grads.map((g) => ({ launchpad: g.launchpad, dex: g.migrated_dex, reserve: latest.get(g.address) ?? (g.reserve_usd === null ? null : Number(g.reserve_usd)) })).filter((d) => d.reserve !== null);
  return { rows, dots };
}

/** One week of the sample (tokens launched in [from, to)), for the Weekly report. Week-over-week only makes sense
 * when both weeks come from the daily capture: `daily` says which share of the week's tokens did. */
function week(pools: Pool[], definition: Definition, from: number, to: number) {
  const g = pools.filter((p) => p.createdAt >= from && p.createdAt < to);
  const lives = new Map(g.map((p) => [p.address, lifetime(p.minutes, p.createdAt, p.observedAt, definition)]));
  const e1 = g.filter((p) => p.observedAt - p.createdAt >= 3_600);
  const alive1h = e1.filter((p) => lives.get(p.address)!.hours > 1).length;
  const ever = g.filter((p) => lives.get(p.address)!.everAlive).length;
  const deadAlive = g.map((p) => lives.get(p.address)!).filter((l) => l.everAlive && !l.censored).map((l) => l.hours).sort((a, b) => a - b);
  const byLp = [...new Set(g.map((p) => p.launchpad))].map((launchpad) => {
    const x = g.filter((p) => p.launchpad === launchpad);
    const k = x.filter((p) => lives.get(p.address)!.everAlive).length;
    return { launchpad, n: x.length, k, ...wilson(k, x.length) };
  }).filter((x) => x.n >= 30).sort((a, b) => b.pct - a.pct);
  const lot = lottery(g, LAUNCHPADS);
  return {
    from: new Date(from * 1000).toISOString(), to: new Date(to * 1000).toISOString(),
    sampled: g.length, daily: g.length ? g.filter((p) => p.capture_kind === "daily").length / g.length : 0,
    everAlive: { k: ever, n: g.length, ...wilson(ever, g.length) },
    alive1h: { k: alive1h, n: e1.length, ...wilson(alive1h, e1.length) },
    medianDeathHours: deadAlive.length ? deadAlive[Math.floor(deadAlive.length / 2)] : null, deaths: deadAlive.length,
    bestLaunchpad: byLp[0] ?? null, launchpads: byLp,
    lottery: { measured: lot.measured, reached: lot.reached },
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/cache.ts")) {
  const db = await openDb();
  const pools = await load(db);
  const grad = await graduationFacts(db, pools);
  const computedAt = new Date().toISOString();
  const dailyDays = new Set(pools.filter((p) => p.capture_kind === "daily").map((p) => p.cohort_day)).size;

  for (const definition of Object.values(DEFINITIONS)) {
    const def = definition.name;
    await write(db, `overview:${def}`, {
      computedAt, definition: def,
      cohort: await latestCohort(db, pools, definition),
      insights: insights(pools, definition, grad),
    });
    await write(db, `survival:${def}`, {
      computedAt, definition: def, pools: pools.length,
      curves: curvesByLaunchpad(pools, definition),
      /* All launchpads pooled as sampled (not weighted by launches): the page says so. */
      all: curveOf("all", definition, pools.map((p) => lifetime(p.minutes, p.createdAt, p.observedAt, definition))),
      days: { first: pools.reduce((m, p) => (p.created_at < m ? p.created_at : m), "9999"), last: pools.reduce((m, p) => (p.created_at > m ? p.created_at : m), "") },
      funnel: funnel(pools, definition),
      killZone: { all: killZone(pools, definition, LAUNCHPADS), pumpFun: killZone(pools, definition, ["pump-fun"]), pumpSwap: killZone(pools, definition, ["pumpswap"]) },
      neverAlive: neverAlive(pools, definition),
      pump: pumpConditional(pools, definition),
    });
    await write(db, `odds:${def}`, {
      computedAt, definition: def,
      lottery: [LAUNCHPADS, ...LAUNCHPADS.map((l) => [l])].map((l) => lottery(pools, l)),
      traits: traits(pools, definition),
      launchHour: [launchHour(pools, definition, ["pump-fun"]), launchHour(pools, definition, ["pumpswap"]), launchHour(pools, definition, LAUNCHPADS)],
    });
    await write(db, `degen:${def}`, {
      computedAt, definition: def, dailyDays, minDays: DEGEN_MIN_DAYS,
      windows: degenComponents(pools, definition).filter((w) => w.window.startsWith("daily|")),
    });
  }
  await write(db, "launchpads", { computedAt, graduation: grad });
  for (const definition of Object.values(DEFINITIONS)) {
    await write(db, `highlights:${definition.name}`, { computedAt, definition: definition.name, ...(await highlights(db, pools, definition)) });
    await write(db, `league:${definition.name}`, { computedAt, definition: definition.name, ...(await league(db, pools, definition)), pump: pumpConditional(pools, definition) });
  }
  /* Weekly report: the 7 days before the latest daily capture started, and the 7 days before those */
  {
    const run = await db.get<{ started_at: string }>("SELECT started_at FROM runs WHERE job = 'capture' AND finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 1");
    const end = run ? Math.floor(Date.parse(run.started_at) / 1000) : Math.floor(Date.now() / 1000);
    for (const definition of Object.values(DEFINITIONS)) {
      await write(db, `weekly:${definition.name}`, { computedAt, definition: definition.name, current: week(pools, definition, end - 7 * 86_400, end), previous: week(pools, definition, end - 14 * 86_400, end - 7 * 86_400) });
    }
  }
  /* Launches indexed per UTC cohort day (daily capture and backfill windows), for the SOL ETF page */
  await write(db, "launches", { computedAt, windows: degenComponents(pools, DEFINITIONS.default).map((w) => ({ window: w.window, launches: w.launches, sampled: w.sampled })) });
  await write(db, "themes", { computedAt, ...themes(pools, DEFINITIONS.default) });
  await write(db, "etf", { computedAt, ...(await etfPanel(db)) });
  const keys = await db.all<{ key: string; computed_at: string }>("SELECT key, computed_at FROM workspace_cache ORDER BY key");
  console.log(`cache: ${keys.length} keys (${keys.map((k) => k.key).join(", ")}); daily capture days ${dailyDays}`);
  await db.close();
}

export { wilson };
