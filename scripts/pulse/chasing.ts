import { LOTTERY_RULE, lotteryEntry, lotteryMultiple, lotteryOnEntryPool, lotteryPeak } from "../../lib/core/odds.ts";
import type { Store } from "./db.ts";
import type { Pool } from "./workspace.ts";
import { weightedShare } from "./weights.ts";

/**
 * "Chasing the pump" (Matej, 7 December 2026): does a token that already rose between its first trade and our entry
 * (minutes 5–15) keep rising? Ratio = entry price ÷ open of the first minute candle (in minute 0–1 after launch). Outcome:
 * 2× from the entry with the peak on the curve only (minutes before the graduation minute), because the price often
 * doubles inside the curve's last minute as bots complete it (checked by hand on Warren, 2 Dec, and on $GRIND and $ABU
 * with the curve and the new pool read apart). Tokens whose graduation came before minute 15 (entry not on the curve) are
 * left out. For "over 5×" the card also counts the doubles at or after graduation.
 */
export const CHASING_BANDS: Array<[string, number, number]> = [["Under 1×", 0, 1], ["1–2×", 1, 2], ["2–5×", 2, 5], ["Over 5×", 5, Infinity]];

export type ChasingInputs = { firstOpen: Map<string, { t: number; open: number }>; graduatedAt: Map<string, number> };

export async function chasingInputs(db: Store): Promise<ChasingInputs> {
  const first = await db.all<{ address: string; t: number; open: number | null }>(
    "SELECT o.address, o.t, o.open FROM ohlcv_minutes o JOIN (SELECT address, MIN(t) AS t FROM ohlcv_minutes WHERE open IS NOT NULL AND volume > 0 GROUP BY address) f ON f.address = o.address AND f.t = o.t"
  );
  const grads = await db.all<{ address: string; migrated_created_at: string | null }>("SELECT address, migrated_created_at FROM graduations WHERE migrated_created_at IS NOT NULL");
  return {
    firstOpen: new Map(first.filter((r) => r.open !== null && Number(r.open) > 0).map((r) => [r.address, { t: Number(r.t), open: Number(r.open) }])),
    graduatedAt: new Map(grads.map((r) => [r.address, Date.parse(r.migrated_created_at!) / 1000])),
  };
}

/** One token: its ratio, whether its entry was on the curve, the 2× on the curve and the 2× at or after graduation. */
function measure(p: Pool, inputs: ChasingInputs) {
  const entry = lotteryEntry(p.minutes, p.createdAt);
  if (entry === null) return null;
  const to = p.createdAt + LOTTERY_RULE.baselineToMin * 60;
  const g = inputs.graduatedAt.get(p.address);
  const gMin = g !== undefined && g >= p.createdAt ? Math.floor(g / 60) * 60 : null;
  if (gMin !== null && gMin < to) return { entry, onCurve: false as const };
  const curve = lotteryPeak(p.minutes, to, gMin ?? Infinity);
  const all = lotteryMultiple(p.minutes, p.createdAt) ?? 0;
  const curveX = curve ? curve.value / entry : 0;
  return { entry, onCurve: true as const, curve2: curveX >= 2, any2: all >= 2, atGraduation2: gMin !== null && all >= 2 && curveX < 2 };
}

export function chasing(pools: Pool[], inputs: ChasingInputs, launchpads: string[]) {
  const weighted = launchpads.length > 1;
  const items = pools.filter((p) => launchpads.includes(p.launchpad)).flatMap((p) => {
    const f = inputs.firstOpen.get(p.address);
    const start = Math.floor(p.createdAt / 60) * 60;
    if (!f || f.t < start || f.t >= start + 120) return [];
    const m = measure(p, inputs);
    if (!m || !m.onCurve) return [];
    return [{ p, ratio: m.entry / f.open, ...m }];
  });
  const w = (i: (typeof items)[number]) => (weighted ? i.p.w : 1);
  return {
    launchpads, weighted, measured: items.length,
    bands: CHASING_BANDS.map(([label, lo, hi]) => {
      const g = items.filter((i) => i.ratio >= lo && i.ratio < hi);
      const s = weightedShare(g.map((i) => ({ x: i.curve2, w: w(i) })));
      const after = weightedShare(g.map((i) => ({ x: i.atGraduation2, w: w(i) })));
      return { label, k: s.k, n: s.n, pct: s.n ? s.pct : null, low: s.low, high: s.high, kAfter: after.k, pctAfter: s.n ? after.pct : null };
    }),
  };
}

/** For the Q&A "What happens to the price at graduation?" (7 December 2026): of the tokens measured by the main lottery
 * that doubled when every peak counts (the rule before 7 December), how many doubled only at graduation or after it (not
 * on the pool of the entry price). Counts, not weighted. */
export function doublesAtGraduation(pools: Pool[], inputs: ChasingInputs, launchpads: string[]) {
  let doubled = 0, atGraduation = 0;
  for (const p of pools.filter((x) => launchpads.includes(x.launchpad) && x.minutes.some((m) => m.close != null))) {
    const r = lotteryOnEntryPool(p.minutes, p.createdAt, inputs.graduatedAt.get(p.address) ?? null);
    if (r.kind !== "measured") continue;
    if ((lotteryMultiple(p.minutes, p.createdAt) ?? 0) < 2) continue;
    doubled += 1;
    if (r.onEntryPool < 2) atGraduation += 1;
  }
  return { launchpads, doubled, atGraduation };
}
