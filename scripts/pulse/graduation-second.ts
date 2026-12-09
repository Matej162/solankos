import { liquidityByLaunchpad, type GraduateLiquidity } from "../../lib/core/liquidity.ts";
import type { Store } from "./db.ts";
import type { Pool } from "./workspace.ts";

/**
 * "The graduation second" (Launchpads, 7 December 2026). Our minute series of a sampled token holds the launch pool's
 * candles and, after graduation, the new pool's candles in one series (a minute with trades in both: the close of the
 * pool with more volume). So the graduation minute itself is mixed, and the change is measured across it: the last close
 * before the graduation minute (the curve) against the first close after it (the new pool). The split of that change
 * into "last seconds of the curve" and "move to the new pool" needs the two pools read apart, done by hand for three
 * tokens (Warren, $GRIND, $ABU): the jump was inside the curve's last minute. A claim needs MIN_GRADUATES graduates.
 */
export const MIN_GRADUATES = 30;
/** Checked trade by trade (Matej, 7 December 2026): Warren / SOL, pump.fun → PumpSwap, 2 December 2026 09:35 UTC. */
const CHECKED_EXAMPLE = "5unkLZ6jy8zKTPQhBz2Cs6mk6ZNa8729ZgzNiw6YZmzB";

export async function migratedPools(db: Store) {
  return new Map((await db.all<{ address: string; migrated_pool: string | null }>("SELECT address, migrated_pool FROM graduations")).map((r) => [r.address, r.migrated_pool]));
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

export function graduationSecond(pools: Pool[], graduatedAt: Map<string, number>, migrated: Map<string, string | null>, liquidity: GraduateLiquidity[]) {
  const liq = liquidityByLaunchpad(liquidity);
  const items = pools.filter((p) => p.launchpad !== "pumpswap").flatMap((p) => {
    const g = graduatedAt.get(p.address);
    if (g === undefined || g < p.createdAt) return [];
    const gMin = Math.floor(g / 60) * 60;
    const priced = p.minutes.filter((m) => m.close != null && m.volume > 0).sort((a, b) => a.t - b.t);
    const before = priced.filter((m) => m.t < gMin).at(-1), after = priced.find((m) => m.t > gMin);
    if (!before || !after || !(before.close! > 0)) return [];
    return [{ p, gMin, ratio: after.close! / before.close!, gap: (after.t - before.t) / 60 }];
  });
  const byLaunchpad = [...new Set(items.map((i) => i.p.launchpad))].map((launchpad) => {
    const its = items.filter((i) => i.p.launchpad === launchpad);
    return {
      launchpad, n: its.length,
      medianChangePct: its.length ? (median(its.map((i) => i.ratio))! - 1) * 100 : null,
      doubled: its.filter((i) => i.ratio >= 2).length,
      medianGapMinutes: median(its.map((i) => i.gap)),
      liquidity: liq[launchpad] ?? null,
    };
  }).sort((a, b) => b.n - a.n);
  /* one real, typical example (Matej, 9 December 2026; before: the hand-checked Warren, +227 %, an outlier): the pump.fun
   * graduate whose change across the graduation minute is closest to the pump.fun median, with at least three minute
   * closes in the 16 minutes drawn; the hand-checked token only when no other qualifies */
  const drawnMinutes = (i: (typeof items)[number]) => i.p.minutes.filter((m) => m.close != null && m.t >= i.gMin - 8 * 60 && m.t <= i.gMin + 8 * 60).length;
  const pumpItems = items.filter((i) => i.p.launchpad === "pump-fun" && drawnMinutes(i) >= 3);
  const pumpMedian = median(pumpItems.map((i) => i.ratio));
  const typical = pumpMedian === null ? undefined : [...pumpItems].sort((x, y) => Math.abs(Math.log(x.ratio / pumpMedian)) - Math.abs(Math.log(y.ratio / pumpMedian)) || y.gMin - x.gMin)[0];
  const pick = typical ?? items.find((i) => i.p.address === CHECKED_EXAMPLE);
  const example = pick ? {
    launchpad: pick.p.launchpad, name: pick.p.name, address: pick.p.address, migratedPool: migrated.get(pick.p.address) ?? null,
    graduatedAt: new Date((graduatedAt.get(pick.p.address) ?? pick.gMin) * 1000).toISOString(), checked: pick.p.address === CHECKED_EXAMPLE,
    changePct: (pick.ratio - 1) * 100,
    minutes: pick.p.minutes.filter((m) => m.close != null && m.t >= pick.gMin - 8 * 60 && m.t <= pick.gMin + 8 * 60).sort((a, b) => a.t - b.t).map((m) => ({ t: m.t, close: m.close!, volume: m.volume })),
    graduationMinute: pick.gMin,
  } : null;
  return { minGraduates: MIN_GRADUATES, byLaunchpad, example };
}
