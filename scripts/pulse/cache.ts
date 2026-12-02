import { DEFINITIONS, type Definition } from "./definitions.ts";
import { openDb, type Store } from "./db.ts";
import { etfPanel } from "./etf-panel.ts";
import { graduationFacts, neverAlive, pumpConditional, wilson } from "./insights.ts";
import { lifetime } from "./lifetimes.ts";
import { curveOf, curvesByLaunchpad } from "./survival.ts";
import { degenComponents, funnel, heatmap, killZone, LAUNCHPADS, load, lottery, themes, type Pool } from "./workspace.ts";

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
      heatmap: LAUNCHPADS.map((l) => heatmap(pools, definition, [l])).concat([heatmap(pools, definition, LAUNCHPADS)]),
    });
    await write(db, `degen:${def}`, {
      computedAt, definition: def, dailyDays, minDays: DEGEN_MIN_DAYS,
      windows: degenComponents(pools, definition).filter((w) => w.window.startsWith("daily|")),
    });
  }
  await write(db, "launchpads", { computedAt, graduation: grad });
  await write(db, "themes", { computedAt, ...themes(pools, DEFINITIONS.default) });
  await write(db, "etf", { computedAt, ...(await etfPanel(db)) });
  const keys = await db.all<{ key: string; computed_at: string }>("SELECT key, computed_at FROM workspace_cache ORDER BY key");
  console.log(`cache: ${keys.length} keys (${keys.map((k) => k.key).join(", ")}); daily capture days ${dailyDays}`);
  await db.close();
}

export { wilson };
