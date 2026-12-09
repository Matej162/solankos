import { cached } from "@/lib/server/db";
import { LOTTERY_RULE } from "@/lib/core/odds";
import { launchDays, type LaunchWindowRow } from "@/lib/core/launch-days";

/** The Weekly report's numbers (8 December 2026): the page, its "Copy for X" post and the shared card
 * (app/api/og/weekly) read the same week from here. */
/* pct is null (JSON of NaN) for an empty week; shown: at least MIN_ALIVE tokens behind an "alive at" share */
export type Share = { k: number; n: number; pct: number | null; low: number | null; high: number | null; shown?: boolean };
export type Life = { pool?: string; address: string | null; image: string | null; symbol: string; launchpad: string; createdAt: string; hours: number; alive: boolean; graduated?: boolean };
export type Reach = { multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null };
export type Week = {
  /* hours and whole days of the week the daily capture covered (cache.ts coveredHours) */
  capturedHours?: number; capturedDays?: number;
  from: string; to: string; sampled: number; daily: number; everAlive: Share; alive1h: Share; medianLifeHours: number | null; deaths: number;
  lottery: { measured: number; reached: Reach[] };
  /* from the Weekly redesign (8 December 2026); older caches have none */
  survivors?: Array<{ launchpad: string; sampled: number; alive24: { pct: number; alive: number } | null; alive24SoFar: number; day7: { k: number; n: number; pct: number | null; shown: boolean } | null }>;
  killZone?: { floorMinutes: number; deathsObserved: number; histogram: Array<{ label: string; k: number; share: number; belowFloor: boolean; partlyBelowFloor: boolean; tooFew: boolean }> };
  lifespans?: { longest: Life | null; fastest: Life | null; everAlive: number; floorMinutes: number };
};
export type Etf = { tickers: string[]; days: Array<{ date: string; total: { flow: { value: number | null; reason?: string }; assets?: { value: number | null; reason?: string } } }> };

export const d = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
export const usd = (v: number) => (v === 0 ? "$0" : `${v < 0 ? "−" : "+"}$${(Math.abs(v) / 1e6).toFixed(1)}M`);
export const pctChange = (a: number, b: number) => ((a - b) / b) * 100;
export const signed = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
export const num = (v: number) => Math.round(v).toLocaleString("en-US");
/* shares: one decimal under 10 % and over 90 %, whole between ("98%", "2.2%", "99.4%") */
export const share = (v: number) => (v < 10 || v > 90 ? `${v.toFixed(1).replace(/\.0$/, "")}%` : `${Math.round(v)}%`);
/** "1 in N new tokens doubled …" (2× first, 10× after it), under the Odds page's rule: "1 in N" only from
 * LOTTERY_RULE.minHitsForPoint tokens up; fewer: the count and "at best about". */
export function oddsPost(measured: number, r2: Reach | undefined, r10: Reach | undefined) {
  if (!measured || !r2) return null;
  const tail = "weighted by launches, peaks before graduation, PumpSwap not counted";
  const two = r2.k >= LOTTERY_RULE.minHitsForPoint
    ? `1 in ${num(r2.oneIn!)} new tokens doubled from their price at minutes 5–15, before graduation (${num(r2.k)} of ${num(measured)} measured, ${tail}).`
    : r2.k ? `${num(r2.k)} of ${num(measured)} measured new tokens doubled from their price at minutes 5–15, before graduation: at best about 1 in ${num(r2.oneInLow!)} (${tail}).`
    : `None of ${num(measured)} measured new tokens doubled from their price at minutes 5–15, before graduation (at best 1 in ${num(r2.oneInLow!)}, ${tail}).`;
  const ten = !r10 ? "" : r10.k >= LOTTERY_RULE.minHitsForPoint ? ` 10×: 1 in ${num(r10.oneIn!)} (${r10.k} tokens).`
    : r10.k ? ` 10×: ${r10.k} token${r10.k > 1 ? "s" : ""}, at best about 1 in ${num(r10.oneInLow!)}.`
    : ` 10×: none (at best 1 in ${num(r10.oneInLow!)}).`;
  return two + ten;
}

/** The week's numbers the page, the X post and the shared card (app/api/og/weekly) all use. */
export async function weekFacts(def: "strict" | "default") {
  const [w, launches, etf] = await Promise.all([cached<{ current: Week; previous: Week }>(`weekly:${def}`), cached<{ windows: LaunchWindowRow[] }>("launches"), cached<Etf>("etf")]);
  if (!w) return null;
  const c = w.current;
  const end = Date.parse(c.to);
  const title = `${d(c.from)} – ${d(new Date(end - 86_400_000).toISOString())} 2026`;
  /* launches per UTC day of the week, the Highlights rule (lib/core/launch-days.ts); a day no window covers is empty */
  const days = launchDays(launches?.windows ?? [], { from: c.from, to: c.to });
  const covered = days.filter((x) => x.launches !== null);
  const launchTotal = covered.reduce((s, x) => s + x.launches!, 0);
  const etfWeek = (etf?.days ?? []).filter((x) => x.date >= c.from.slice(0, 10) && x.date < c.to.slice(0, 10));
  const etfPublished = etfWeek.filter((x) => x.total.flow.value !== null);
  const etfSum = etfPublished.reduce((s, x) => s + x.total.flow.value!, 0);
  const never = c.sampled && c.everAlive.pct !== null ? 100 - c.everAlive.pct : null;
  return { w, c, end, title, days, covered, launchTotal, etfWeek, etfPublished, etfSum, never };
}

