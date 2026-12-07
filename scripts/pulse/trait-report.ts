import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { LOTTERY_RULE, lotteryMultiple, traitCompare, TRAIT_RULE, type TraitBand } from "../../lib/core/odds.ts";
import { DAY_LATER_HOURS, DEFINITIONS, lifetime, realMarketFrom, tradedMinutes, type Definition } from "../../lib/core/survival-rules.ts";
import { openStore } from "./store.ts";
import { LAUNCH_PADS, load, type Pool } from "./workspace.ts";
import { weightedShare } from "./weights.ts";

/**
 * Read-only report for decisions on Odds (Matej, 7 December 2026), run after cache.ts in the cache-only workflow: only
 * SELECTs (openStore, no schema statements), no API call. Writes out/trait-report.md (kept in the run's artifact).
 *   1 launch traits: GT Score, developer share, socials (from the fresh workspace_cache, the numbers the page shows) and
 *     early trading (traded minutes in the first 15 min against a real market at 25 h or later), strict and default,
 *     pump.fun and all launchpads except PumpSwap (weighted by launches)
 *   A "chasing the pump": entry price (VWAP of minutes 5–15) against the first traded price (open of the first minute
 *     candle, minute 0–1), with the lottery's 2× and 10× from the entry (same rule as the Odds ladder)
 *   B fast vs slow graduates (pump.fun → PumpSwap): minutes from launch to graduation against a real market after it
 *   npx tsx scripts/pulse/trait-report.ts
 */
const db = await openStore();
const pools = await load(db);
const cache = new Map((await db.all<{ key: string; payload: string }>("SELECT key, payload FROM workspace_cache WHERE key IN ('odds:strict', 'odds:default')")).map((r) => [r.key, JSON.parse(r.payload)]));
/* first traded price: the open of each pool's first minute candle with a price */
const firstOpen = new Map(
  (await db.all<{ address: string; t: number; open: number | null }>(
    "SELECT o.address, o.t, o.open FROM ohlcv_minutes o JOIN (SELECT address, MIN(t) AS t FROM ohlcv_minutes WHERE open IS NOT NULL AND volume > 0 GROUP BY address) f ON f.address = o.address AND f.t = o.t"
  )).map((r) => [r.address, { t: Number(r.t), open: r.open === null ? null : Number(r.open) }])
);
const grads = new Map((await db.all<{ address: string; migrated_created_at: string | null }>("SELECT address, migrated_created_at FROM graduations")).map((r) => [r.address, r.migrated_created_at]));
await db.close();

const lines: string[] = [];
const say = (s = "") => lines.push(s);
const big = (v: number) => Math.round(v).toLocaleString("en-US");
const pc = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? "–" : v === 0 ? "0%" : v < 0.995 ? `${v.toFixed(2)}%` : v < 9.95 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);
const gapOf = (g: number) => `${g >= 9.95 ? g.toFixed(0) : g.toFixed(1)}×`;
const VIEWS = [{ name: "pump.fun", pads: ["pump-fun"] }, { name: "all except PumpSwap, weighted", pads: LAUNCH_PADS }];

type Row = TraitBand & { low?: number; high?: number };
/** One trait's bands under the page rule: shown (n >= 30), the "× gap" or why not. */
function verdict(bands: Row[]) {
  const known = bands.reduce((s, b) => s + b.n, 0);
  const top = bands.reduce((a, b) => (b.n > a.n ? b : a), bands[0]);
  if (known && top.n / known >= TRAIT_RULE.oneBandShare && known - top.n < TRAIT_RULE.minBand) return "one band holds ≥90%";
  const c = traitCompare(bands, "ever");
  if (c.gap !== null) return `${gapOf(c.gap)} gap (${c.best!.label} vs ${c.worst!.label})`;
  if (c.shown.length < 2) return `no clear difference yet (${c.shown.length} band(s) with ≥${TRAIT_RULE.minBand})`;
  if (c.bestAlive < TRAIT_RULE.minBestAlive) return `no clear difference yet (better band ${c.bestAlive} hits, <${TRAIT_RULE.minBestAlive})`;
  return `${c.worstAlive ? "few" : "none"} alive in the lower band: ${c.best!.label} ${c.bestAlive}/${big(c.best!.n)} vs ${c.worst!.label} ${c.worstAlive}/${big(c.worst!.n)}, no ratio`;
}
function table(title: string, outcome: string, bands: Row[]) {
  say(`| ${title} | ${outcome} | ${bands.map((b) => `${b.label}: ${b.k}/${big(b.n)} ${pc(b.pct)}${b.low !== undefined && b.n ? ` [${pc(b.low)}–${pc(b.high)}]` : ""}`).join(" · ")} | ${verdict(bands)} |`);
}
const share = (items: Array<{ x: boolean; w: number }>, label: string): Row => { const s = weightedShare(items); return { label, k: s.k, n: s.n, pct: s.n ? s.pct : null, low: s.low, high: s.high }; };

/* ---------- 1 launch traits ---------- */
say(`# Trait report (${new Date().toISOString()})`);
say();
say(`Rule: a band is shown with ≥${TRAIT_RULE.minBand} tokens; a "× gap" only when both bands compared have ≥${TRAIT_RULE.minBestAlive} hits (from 7 December 2026); otherwise counts, no ratio. k = pool count, share weighted by launches in the "all" view.`);
for (const def of Object.values(DEFINITIONS)) {
  const odds = cache.get(`odds:${def.name}`);
  for (const view of VIEWS) {
    const page = view.pads.length === 1 ? odds?.traits : odds?.traitsLaunches;
    say();
    say(`## 1 Traits · ${def.name} · ${view.name}`);
    say();
    say("| trait | outcome | bands (k/n share [95% CI]) | verdict |");
    say("|---|---|---|---|");
    for (const id of ["gt", "dev", "socials"]) {
      const t = page?.traits?.find((x: { id: string }) => x.id === id);
      if (!t) { say(`| ${id} | – | not in the cache | – |`); continue; }
      table(t.label, "ever alive", t.bands);
      if (id !== "socials") table(t.label, "alive at 24 h", t.bands.map((b: any) => ({ label: b.label, k: b.k24 ?? 0, n: b.n, pct: b.pct24 ?? null, low: b.low24, high: b.high24 })));
    }
    /* early trading: read at 25 h or later; outcome a real trade at 25 h or later (window 1–25 h, without minutes 0–15) */
    const base = pools.filter((p) => view.pads.includes(p.launchpad) && p.capture_kind === "daily" && p.observedAt - p.createdAt >= DAY_LATER_HOURS * 3_600);
    const weighted = view.pads.length > 1;
    const item = (p: Pool) => ({ x: realMarketFrom(p.minutes, p.createdAt, DAY_LATER_HOURS, def), w: weighted ? p.w : 1 });
    const tm = new Map(base.map((p) => [p.address, tradedMinutes(p.minutes, p.createdAt)]));
    const early: Row[] = [["0–2 min", 0, 2], ["3–9 min", 3, 9], ["10–15 min", 10, 15]].map(([label, lo, hi]) => share(base.filter((p) => tm.get(p.address)! >= (lo as number) && tm.get(p.address)! <= (hi as number)).map(item), label as string));
    table("Early trading (traded minutes, first 15)", "alive a day later (real trade ≥25 h)", early);
    const all = share(base.map(item), "all");
    say(`| (average) | alive a day later | all ${all.k}/${big(all.n)} ${pc(all.pct)} | read ≥25 h after launch |`);
  }
}

/* ---------- A chasing the pump ---------- */
say();
say("## A Chasing the pump (definition-independent: the lottery uses prices, not the survival definition)");
say();
say(`Entry = VWAP of minutes ${LOTTERY_RULE.baselineFromMin}–${LOTTERY_RULE.baselineToMin}; first price = open of the first priced minute candle, if it is in minute 0–1 after launch. Peak must hold two traded minutes (lottery rule). "1 in N" only with ≥${LOTTERY_RULE.minHitsForPoint} hits.`);
const A_BANDS: Array<[string, number, number]> = [["under 1× (fell)", 0, 1], ["1–2×", 1, 2], ["2–5×", 2, 5], ["over 5× (pumped before entry)", 5, Infinity]];
const aItems = pools.flatMap((p) => {
  const f = firstOpen.get(p.address);
  if (!f || f.open === null || !(f.open > 0) || f.t < Math.floor(p.createdAt / 60) * 60 || f.t >= Math.floor(p.createdAt / 60) * 60 + 120) return [];
  const from = p.createdAt + LOTTERY_RULE.baselineFromMin * 60, to = p.createdAt + LOTTERY_RULE.baselineToMin * 60;
  const win = p.minutes.filter((m) => m.t >= from && m.t < to && m.close != null && m.volume > 0);
  const vol = win.reduce((s, m) => s + m.volume, 0);
  if (!vol) return [];
  const entry = win.reduce((s, m) => s + m.close! * m.volume, 0) / vol;
  const multiple = lotteryMultiple(p.minutes, p.createdAt);
  return multiple === null ? [] : [{ p, ratio: entry / f.open, multiple }];
});
const oneIn = (r: Row) => (r.k >= LOTTERY_RULE.minHitsForPoint && r.pct ? `1 in ${big(100 / r.pct)}` : r.k ? `${r.k} of ${big(r.n)}` : `none of ${big(r.n)}`);
for (const view of [{ name: "all except PumpSwap, weighted", pads: LAUNCH_PADS }, ...LAUNCH_PADS.map((lp) => ({ name: lp, pads: [lp] }))]) {
  const its = aItems.filter((i) => view.pads.includes(i.p.launchpad));
  if (!its.length) continue;
  const weighted = view.pads.length > 1;
  say();
  say(`### A · ${view.name} · n=${big(its.length)} measured with a first price`);
  say();
  say("| target | bands (k/n share, odds) | verdict |");
  say("|---|---|---|");
  for (const x of [2, 10]) {
    const rows = A_BANDS.map(([label, lo, hi]) => share(its.filter((i) => i.ratio >= lo && i.ratio < hi).map((i) => ({ x: i.multiple >= x, w: weighted ? i.p.w : 1 })), label));
    say(`| ${x}× from entry | ${rows.map((r) => `${r.label}: ${r.k}/${big(r.n)} ${pc(r.pct)} (${oneIn(r)})`).join(" · ")} | ${verdict(rows)} |`);
  }
}

/* ---------- B fast vs slow graduates ---------- */
say();
say("## B Fast vs slow graduates (pump.fun → PumpSwap, daily capture; life measured only from minutes after graduation)");
say();
say("Base: graduation time known (graduations.migrated_created_at), read at least 24 h after graduation. Ever alive and alive at 24 h by the definition, the clock starting at graduation.");
const B_BANDS: Array<[string, number, number]> = [["under 10 min", 0, 10], ["10–60 min", 10, 60], ["1–6 h", 60, 360], ["over 6 h", 360, Infinity]];
const gItems = pools.flatMap((p) => {
  if (p.launchpad !== "pump-fun" || p.capture_kind !== "daily") return [];
  const at = grads.get(p.address);
  if (!at) return [];
  const g = Date.parse(at) / 1000;
  if (!(g >= p.createdAt) || p.observedAt - g < 24 * 3_600) return [];
  return [{ p, g, minutesToGrad: (g - p.createdAt) / 60, after: p.minutes.filter((m) => m.t >= Math.floor(g / 60) * 60) }];
});
for (const def of Object.values(DEFINITIONS) as Definition[]) {
  say();
  say(`### B · ${def.name} · n=${big(gItems.length)} graduates`);
  say();
  say("| outcome | bands (k/n share [95% CI]) | verdict |");
  say("|---|---|---|");
  for (const [name, test] of [["ever alive after graduation", (l: ReturnType<typeof lifetime>) => l.everAlive], ["alive 24 h after graduation", (l: ReturnType<typeof lifetime>) => l.everAlive && (l.hours > 24 || (l.censored && l.hours >= 24))]] as const) {
    const rows = B_BANDS.map(([label, lo, hi]) => share(gItems.filter((i) => i.minutesToGrad >= lo && i.minutesToGrad < hi).map((i) => ({ x: test(lifetime(i.after, i.g, i.p.observedAt, def)), w: 1 })), label));
    say(`| ${name} | ${rows.map((r) => `${r.label}: ${r.k}/${big(r.n)} ${pc(r.pct)}${r.n ? ` [${pc(r.low)}–${pc(r.high)}]` : ""}`).join(" · ")} | ${verdict(rows)} |`);
  }
}

const text = lines.join("\n") + "\n";
const out = resolve(import.meta.dirname, "../../out");
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "trait-report.md"), text);
console.log(text);
