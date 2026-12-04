import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { openDb, type Store } from "./db.ts";
import { DEFINITIONS, type Definition } from "./definitions.ts";
import { lifetime, poolsWithMinutes, type Lifetime, type Minute } from "./lifetimes.ts";
import { aliveAt, weightedKM, weightedShare } from "./weights.ts";
import { enoughAlive } from "../../lib/core/best.ts";

/**
 * The app's headline insights, each with its sample size and for both definitions (definitions.ts):
 *
 *   A  never alive     share of pools that never met the definition, by launchpad (pools at least 24 h old when read,
 *                      so a young pool is not counted dead before it had the chance), with a 95 % Wilson interval
 *   B  graduation      Bags and Meteora DBC: how fast tokens graduate, and what the new pool does after: liquidity
 *                      (latest read), volume and traded minutes in its first 24 h, share ever alive after graduating
 *   C  pump.fun → PumpSwap   the PumpSwap curve is conditional on graduating, so it is not comparable with the
 *                      pump.fun curve as is. Shown: P(graduate | pump.fun launch), S after graduation (PumpSwap),
 *                      their product (alive t hours after graduating, per pump.fun launch), and both curves
 *                      conditional on being alive at 1 h
 *
 *   npx tsx scripts/pulse/insights.ts        prints the tables; everything also goes to out/insights.json
 */

export const CHECKPOINTS = [1, 6, 24, 72, 168];

/** Wilson 95 % interval for k of n, in percent. */
export function wilson(k: number, n: number): { pct: number; low: number; high: number } {
  if (!n) return { pct: NaN, low: NaN, high: NaN };
  const z = 1.96;
  const p = k / n;
  const centre = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return { pct: p * 100, low: Math.max(0, centre - half) * 100, high: Math.min(1, centre + half) * 100 };
}

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const quantile = (values: number[], q: number) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

type PoolData = Awaited<ReturnType<typeof poolsWithMinutes>>[number];

/* ---------- A: never alive ---------- */
export function neverAlive(pools: PoolData[], definition: Definition) {
  const eligible = pools.filter((pool) => pool.observedAt - pool.createdAt >= 86_400);
  const byLaunchpad = new Map<string, { n: number; never: number }>();
  for (const pool of eligible) {
    const life = lifetime(pool.minutes, pool.createdAt, pool.observedAt, definition);
    const entry = byLaunchpad.get(pool.launchpad) ?? { n: 0, never: 0 };
    entry.n += 1;
    if (!life.everAlive) entry.never += 1;
    byLaunchpad.set(pool.launchpad, entry);
  }
  return [...byLaunchpad.entries()].sort((a, b) => b[1].n - a[1].n).map(([launchpad, { n, never }]) => ({ launchpad, definition: definition.name, pools: n, never, ...wilson(never, n) }));
}

/* ---------- B: graduation on Bags and Meteora DBC ---------- */
export async function graduationFacts(db: Store, pools: PoolData[]) {
  const graduations = await db.all<{ address: string; launchpad: string; created_at: string; migrated_created_at: string | null; migrated_dex: string | null; reserve_usd: number | null; read_at: string }>(
    /* daily capture and catch-ups only, as every number (workspace.ts HEADLINE_KINDS) */
    `SELECT g.address, p.launchpad, p.created_at, g.migrated_created_at, g.migrated_dex, g.reserve_usd, g.read_at FROM graduations g JOIN pools p ON p.address = g.address WHERE p.capture_kind != 'backfill'`
  );
  /* Latest liquidity of the destination pool: the newest snapshot (refresh reads the destination), else the read at graduation lookup. */
  const latest = new Map<string, { reserve: number | null; day: string }>();
  for (const row of await db.all<{ address: string; reserve_usd: number | null; day: string }>(
    "SELECT address, reserve_usd, day FROM snapshots WHERE source_pool IS NOT NULL AND source_pool != address AND missing = 0 ORDER BY day"
  )) latest.set(row.address, { reserve: row.reserve_usd, day: row.day });
  const minutesOf = new Map(pools.map((pool) => [pool.address, pool]));
  const all = await db.all<{ launchpad: string; n: number }>("SELECT launchpad, COUNT(*) AS n FROM pools WHERE capture_kind != 'backfill' GROUP BY launchpad");
  const sampleSize = new Map(all.map((row) => [row.launchpad, Number(row.n)]));

  return ["meteora-dbc", "bags-fm"].map((launchpad) => {
    const rows = graduations.filter((g) => g.launchpad === launchpad && g.migrated_created_at);
    const perToken = rows.map((g) => {
      const graduatedAt = Date.parse(g.migrated_created_at!) / 1000;
      const pool = minutesOf.get(g.address);
      /* After graduation the curve is closed. The migration minute still holds the last curve buys, so the new pool's
       * trades are counted from the next minute on. */
      const firstAfter = Math.floor(graduatedAt / 60) * 60 + 60;
      const after: Minute[] = (pool?.minutes ?? []).filter((m) => m.t >= firstAfter);
      const first24 = after.filter((m) => m.t < graduatedAt + 86_400);
      return {
        minutesToGraduate: (graduatedAt - Date.parse(g.created_at) / 1000) / 60,
        reserve: latest.get(g.address)?.reserve ?? g.reserve_usd,
        volume24: first24.reduce((sum, m) => sum + m.volume, 0),
        tradedMinutes24: first24.length,
        aliveAfter: Object.fromEntries(Object.values(DEFINITIONS).map((d) => [d.name, pool ? lifetime(after, graduatedAt, pool.observedAt, d).everAlive : false])),
      };
    });
    const n = perToken.length;
    const count = (f: (t: (typeof perToken)[number]) => boolean) => perToken.filter(f).length;
    return {
      launchpad,
      sampled: sampleSize.get(launchpad) ?? 0,
      graduated: n,
      graduatedPct: wilson(n, sampleSize.get(launchpad) ?? 0),
      minutesToGraduate: { median: median(perToken.map((t) => t.minutesToGraduate)), p90: quantile(perToken.map((t) => t.minutesToGraduate), 0.9) },
      within60min: wilson(count((t) => t.minutesToGraduate <= 60), n),
      newPoolLiquidity: {
        median: median(perToken.map((t) => t.reserve ?? 0)),
        under100: wilson(count((t) => (t.reserve ?? 0) < 100), n),
        under1000: wilson(count((t) => (t.reserve ?? 0) < 1_000), n),
      },
      first24h: {
        medianVolume: median(perToken.map((t) => t.volume24)),
        medianTradedMinutes: median(perToken.map((t) => t.tradedMinutes24)),
        noTrades: wilson(count((t) => t.tradedMinutes24 === 0), n),
      },
      everAliveAfter: Object.fromEntries(Object.values(DEFINITIONS).map((d) => [d.name, wilson(count((t) => t.aliveAfter[d.name]), n)])),
    };
  });
}

/* ---------- C: pump.fun vs PumpSwap, conditional ---------- */
export function pumpConditional(pools: PoolData[], definition: Definition) {
  /* weighted by launches per capture window when the pools carry weights (workspace.load), as every launch number */
  const lives = (launchpad: string) => pools.filter((p) => p.launchpad === launchpad).map((p) => ({ ...lifetime(p.minutes, p.createdAt, p.observedAt, definition), w: (p as { w?: number }).w ?? 1 }));
  const pumpFun = pools.filter((p) => p.launchpad === "pump-fun");
  /* Graduation share among pump.fun pools whose graduation status was read when they were at least 24 h old (Token
   * Info at a backfill capture, or a refresh): a status read at birth misses the later graduations. */
  const eligible = pumpFun.filter((p) => Number(p.status_age_hours ?? 0) >= 24);
  const isGrad = (p: PoolData) => p.curve_completed === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address);
  const graduated = eligible.filter(isGrad);
  const share = weightedShare(eligible.map((p) => ({ x: isGrad(p), w: (p as { w?: number }).w ?? 1 })));
  const pGraduate = { pct: share.pct, low: share.low, high: share.high };
  const pumpLives = lives("pump-fun");
  const swapLives = lives("pumpswap");
  const at = [...new Set([1, ...CHECKPOINTS])];
  const pump = weightedKM(pumpLives, at);
  const swap = weightedKM(swapLives, at);
  /* points with fewer than MIN_ALIVE tokens alive are left out (lib/core/best.ts) */
  const keep = (points: ReturnType<typeof weightedKM>, lv: typeof pumpLives) => points.filter((p) => enoughAlive(aliveAt(lv, p.hours)));
  const conditional = (points: ReturnType<typeof weightedKM>, lv: typeof pumpLives) => {
    const base = points.find((p) => p.hours === 1)!.survival;
    return keep(points, lv).map((p) => ({ hours: p.hours, survival: base > 0 ? Math.min(1, p.survival / base) : NaN, atRisk: p.atRisk }));
  };
  return {
    definition: definition.name,
    pumpFunPools: pumpLives.length,
    pumpSwapPools: swapLives.length,
    pGraduate: { ...pGraduate, graduated: graduated.length, eligible: eligible.length },
    pumpFun: keep(weightedKM(pumpLives, CHECKPOINTS), pumpLives),
    afterGraduation: keep(weightedKM(swapLives, CHECKPOINTS), swapLives),
    perLaunchAfterGraduation: keep(swap, swapLives).filter((p) => CHECKPOINTS.includes(p.hours)).map((p) => ({ hours: p.hours, survival: (pGraduate.pct / 100) * p.survival })),
    givenAlive1h: { pumpFun: conditional(pump, pumpLives), pumpSwap: conditional(swap, swapLives) },
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/insights.ts")) {
  const db = await openDb();
  const pools = await poolsWithMinutes(db);
  const result = {
    computedAt: new Date().toISOString(),
    neverAlive: Object.values(DEFINITIONS).flatMap((d) => neverAlive(pools, d)),
    graduation: await graduationFacts(db, pools),
    pump: Object.values(DEFINITIONS).map((d) => pumpConditional(pools, d)),
  };
  await db.close();
  const out = resolve(import.meta.dirname, "../../out");
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, "insights.json"), JSON.stringify(result, null, 2));

  const pc = (x: { pct: number; low: number; high: number }) => `${x.pct.toFixed(1)}% [${x.low.toFixed(1)}–${x.high.toFixed(1)}]`;
  const usd = (v: number | null) => (v === null ? "-" : `${Math.round(v).toLocaleString("en-US")} $`);
  console.log("A  never alive (pools ≥ 24 h old when read; % [95 % CI])");
  for (const d of Object.values(DEFINITIONS)) {
    console.log(`  ${d.name}`);
    for (const row of result.neverAlive.filter((r) => r.definition === d.name)) console.log(`    ${row.launchpad.padEnd(18)} n=${String(row.pools).padStart(4)}  never alive ${pc(row)}`);
  }
  console.log("\nB  graduation (new pool = Meteora DAMM v2)");
  for (const g of result.graduation) {
    console.log(`  ${g.launchpad}: ${g.graduated} of ${g.sampled} sampled graduated (${pc(g.graduatedPct)})`);
    console.log(`    time to graduate: median ${g.minutesToGraduate.median?.toFixed(1)} min, 90 % within ${g.minutesToGraduate.p90?.toFixed(1)} min; within 60 min ${pc(g.within60min)}`);
    console.log(`    new pool liquidity (latest): median ${usd(g.newPoolLiquidity.median)}; < 100 $ ${pc(g.newPoolLiquidity.under100)}; < 1,000 $ ${pc(g.newPoolLiquidity.under1000)}`);
    console.log(`    first 24 h after: median volume ${usd(g.first24h.medianVolume)}, median traded minutes ${g.first24h.medianTradedMinutes}; no trade at all ${pc(g.first24h.noTrades)}`);
    console.log(`    ever alive after graduating: default ${pc(g.everAliveAfter.default)}, strict ${pc(g.everAliveAfter.strict)}`);
  }
  console.log("\nC  pump.fun → PumpSwap (S = share alive; PumpSwap clock starts at graduation)");
  for (const c of result.pump) {
    console.log(`  ${c.definition}: P(graduate | pump.fun launch) = ${pc(c.pGraduate)} (${c.pGraduate.graduated} of ${c.pGraduate.eligible}); pools pump.fun ${c.pumpFunPools}, PumpSwap ${c.pumpSwapPools}`);
    console.log(`    ${"".padEnd(34)}${CHECKPOINTS.map((h) => (h < 24 ? `${h} h` : `${h / 24} d`).padStart(14)).join("")}`);
    const row = (label: string, points: Array<{ hours: number; survival: number; atRisk?: number }>) =>
      console.log(`    ${label.padEnd(34)}${CHECKPOINTS.map((h) => {
        const p = points.find((x) => x.hours === h);
        return (p ? `${(p.survival * 100).toFixed(1)}%${p.atRisk !== undefined ? ` /${p.atRisk}` : ""}` : "-").padStart(14);
      }).join("")}`);
    row("pump.fun, from launch", c.pumpFun);
    row("PumpSwap, after graduation", c.afterGraduation);
    row("per pump.fun launch, after grad.", c.perLaunchAfterGraduation);
    row("pump.fun | alive at 1 h", c.givenAlive1h.pumpFun);
    row("PumpSwap | alive at 1 h", c.givenAlive1h.pumpSwap);
  }
}
