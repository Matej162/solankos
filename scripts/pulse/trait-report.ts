import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { LOTTERY_RULE, lotteryMultiple, traitCompare, TRAIT_RULE, type TraitBand } from "../../lib/core/odds.ts";
import { DAY_LATER_HOURS, DEFINITIONS, lifetime, realMarketFrom, tradedMinutes, type Definition } from "../../lib/core/survival-rules.ts";
import { openStore } from "./store.ts";
import { LAUNCH_PADS, load, lottery, type Pool } from "./workspace.ts";
import { weightedShare } from "./weights.ts";
import measured from "../../lib/measured/graduation-measured.json" with { type: "json" };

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
const gradRows = await db.all<{ address: string; migrated_pool: string | null; migrated_created_at: string | null }>("SELECT address, migrated_pool, migrated_created_at FROM graduations");
const grads = new Map(gradRows.map((r) => [r.address, r.migrated_created_at]));
const gradPool = new Map(gradRows.map((r) => [r.address, r.migrated_pool]));
/* which pools' minute candles were read into ohlcv_minutes for a sampled pool (launch pool, and the migrated pool once found) */
const fetchedPools = new Map((await db.all<{ address: string; pools: string }>("SELECT address, pools FROM lifetime_fetch")).map((r) => [r.address, r.pools.split(",").filter(Boolean)]));
/* C (7 December 2026): token mints of PumpSwap and pump.fun pools, for the PumpSwap sample check */
const mintOf = new Map((await db.all<{ address: string; token_address: string }>("SELECT address, token_address FROM pools WHERE launchpad IN ('pumpswap', 'pump-fun')")).map((r) => [r.address, r.token_address]));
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
  return `${c.worstAlive ? "few" : "none"} hits in the lower band (alive or reached): ${c.best!.label} ${c.bestAlive}/${big(c.best!.n)} vs ${c.worst!.label} ${c.worstAlive}/${big(c.worst!.n)}, no ratio`;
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

/* ---------- A check: is "chasing the pump" an artefact of graduation? (Matej, 7 December 2026) ----------
 * ohlcv_minutes holds one series per sampled pool: the launch pool's minutes and, once the graduation is found, the
 * migrated pool's minutes summed into it (close from the pool with more volume that minute). So a minute is "curve" before
 * the graduation minute, "PumpSwap" after it, and the graduation minute itself is mixed. */
say();
say("## A check: chasing the pump against graduation");
say();
say("Peak by the lottery rule (two consecutive traded minutes, the first ≥$50 volume; value = lower close of the pair). A pair is \"curve\" when both minutes are before the graduation minute, \"after graduation\" when both are after it, \"spans graduation\" otherwise. Graduation time = graduations.migrated_created_at; tokens without one are counted as not graduated (as far as we know).");
type Peak = { value: number; t: number; t2: number } | null;
/** Peak by the lottery rule over minutes in [from, until), or null. */
function peakIn(minutes: Pool["minutes"], from: number, until = Infinity): Peak {
  const later = minutes.filter((m) => m.t >= from && m.t < until && m.close != null).sort((a, b) => a.t - b.t);
  let best: Peak = null;
  for (let i = 0; i + 1 < later.length; i++) {
    if (later[i].volume < LOTTERY_RULE.minMinuteUsd) continue;
    const v = Math.min(later[i].close!, later[i + 1].close!);
    if (!best || v > best.value) best = { value: v, t: later[i].t, t2: later[i + 1].t };
  }
  return best;
}
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
const gtLink = (pool: string) => `https://www.geckoterminal.com/solana/pools/${pool}`;
const checked = aItems.map((i) => {
  const p = i.p;
  const to = p.createdAt + LOTTERY_RULE.baselineToMin * 60;
  const win = p.minutes.filter((m) => m.t >= p.createdAt + LOTTERY_RULE.baselineFromMin * 60 && m.t < to && m.close != null && m.volume > 0);
  const vol = win.reduce((s, m) => s + m.volume, 0);
  const entry = win.reduce((s, m) => s + m.close! * m.volume, 0) / vol;
  const at = grads.get(p.address);
  const g = at ? Date.parse(at) / 1000 : null;
  const gMin = g !== null ? Math.floor(g / 60) * 60 : null;
  const peak = peakIn(p.minutes, to);
  const where = !peak ? "none" : gMin === null || peak.t2 < gMin ? "curve" : peak.t > gMin ? "after graduation" : "spans graduation";
  const pre = peakIn(p.minutes, to, gMin ?? Infinity);
  const post = gMin !== null ? peakIn(p.minutes, Math.max(to, gMin + 60)) : null;
  const pool2 = gradPool.get(p.address) ?? p.migrated_pool ?? null;
  return { ...i, entry, g, peak, where, pre: pre ? pre.value / entry : 0, post: post ? post.value / entry : 0, pool2, read2: pool2 ? (fetchedPools.get(p.address) ?? []).includes(pool2) : false };
});
/* 1 eight random pump.fun tokens of the 2–5× band that reached 2× (fixed seed, so a rerun lists the same ones) */
{
  let seed = 20261207;
  const rand = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
  const pool = checked.filter((c) => c.p.launchpad === "pump-fun" && c.ratio >= 2 && c.ratio < 5 && c.multiple >= 2);
  const pick: typeof pool = [];
  const copy = [...pool];
  while (pick.length < 8 && copy.length) pick.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  say();
  say(`### 1 Eight random pump.fun tokens, 2–5× band, reached 2× (${pick.length} of ${pool.length})`);
  say();
  say("| token | launched (UTC) | entry $ | peak $ (×) | peak minute (UTC) | where | curve only × | after graduation only × | graduated (UTC) | migrated pool read | launch pool | migrated pool |");
  say("|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const c of pick) say(`| ${c.p.name} | ${iso(c.p.createdAt)} | ${c.entry.toPrecision(4)} | ${c.peak!.value.toPrecision(4)} (${c.multiple.toFixed(1)}×) | ${iso(c.peak!.t)} | ${c.where} | ${c.pre.toFixed(1)}× | ${c.g ? `${c.post.toFixed(1)}×` : "–"} | ${c.g ? iso(c.g) : "– (none known)"} | ${c.pool2 ? (c.read2 ? "yes" : "no") : "–"} | ${gtLink(c.p.address)} | ${c.pool2 ? gtLink(c.pool2) : "–"} |`);
  const counts = (list: typeof pool) => ["curve", "spans graduation", "after graduation"].map((w) => `${w} ${list.filter((c) => c.where === w).length}`).join(", ");
  say();
  say(`Where the peak is, all ${pool.length} such tokens: ${counts(pool)}.`);
  const all2 = checked.filter((c) => c.p.launchpad === "pump-fun" && c.multiple >= 2);
  say(`All pump.fun tokens that reached 2× (any band, n=${all2.length}): ${counts(all2)}.`);
}
/* 2 price at graduation: last close before the graduation minute against the first close after it */
{
  const jumps = pools.flatMap((p) => {
    const at = grads.get(p.address);
    if (!at || p.launchpad === "pumpswap") return [];
    const gMin = Math.floor(Date.parse(at) / 1000 / 60) * 60;
    const priced = p.minutes.filter((m) => m.close != null && m.volume > 0).sort((a, b) => a.t - b.t);
    const before = priced.filter((m) => m.t < gMin).at(-1), after = priced.find((m) => m.t > gMin);
    if (!before || !after) return [];
    return [{ p, diff: after.close! / before.close! - 1, gapMin: (after.t - before.t) / 60 }];
  });
  const q = (xs: number[], f: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(f * (s.length - 1) + 0.5))] : NaN; };
  say();
  say("### 2 Price at graduation: last curve close (minute before graduation) → first close after the graduation minute");
  say();
  say("| launchpad | graduates with both prices | median |difference| | 90th percentile | largest | over 10% | median minutes between the two closes |");
  say("|---|---|---|---|---|---|---|");
  for (const lp of [...new Set(jumps.map((j) => j.p.launchpad))]) {
    const js = jumps.filter((j) => j.p.launchpad === lp), abs = js.map((j) => Math.abs(j.diff) * 100);
    say(`| ${lp} | ${js.length} | ${q(abs, 0.5).toFixed(1)}% | ${q(abs, 0.9).toFixed(1)}% | ${Math.max(...abs).toFixed(1)}% | ${js.filter((j) => Math.abs(j.diff) > 0.1).length} | ${q(js.map((j) => j.gapMin), 0.5).toFixed(0)} |`);
  }
  const worst = [...jumps].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 5);
  say();
  say(`Largest five: ${worst.map((j) => `${j.p.name} ${(j.diff * 100).toFixed(0)}% over ${j.gapMin.toFixed(0)} min (${gtLink(j.p.address)})`).join("; ")}.`);
}
/* 3 A again with peaks only on the curve, and only after graduation (non-graduates: no peak after) */
for (const [name, key] of [["peaks before graduation only (curve)", "pre"], ["peaks after graduation only (non-graduates count as not reached)", "post"]] as const) {
  for (const view of [{ name: "all except PumpSwap, weighted", pads: LAUNCH_PADS }, { name: "pump-fun", pads: ["pump-fun"] }]) {
    const its = checked.filter((c) => view.pads.includes(c.p.launchpad));
    const weighted = view.pads.length > 1;
    say();
    say(`### 3 A, ${name} · ${view.name} · n=${big(its.length)}`);
    say();
    say("| target | bands (k/n share, odds) | verdict |");
    say("|---|---|---|");
    for (const x of [2, 10]) {
      const rows = A_BANDS.map(([label, lo, hi]) => share(its.filter((i) => i.ratio >= lo && i.ratio < hi).map((i) => ({ x: i[key] >= x, w: weighted ? i.p.w : 1 })), label));
      say(`| ${x}× from entry | ${rows.map((r) => `${r.label}: ${r.k}/${big(r.n)} ${pc(r.pct)} (${oneIn(r)})`).join(" · ")} | ${verdict(rows)} |`);
    }
  }
}

/* 4 the main lottery three ways (Matej, 7 December 2026): (a) as on the page; (b) peaks only on the pool of the entry
 * price, before the graduation minute; (c) graduates only, after graduation, base = first close on the new pool after the
 * graduation minute, peak from the minutes after that base. Same pools as the page's lottery (workspace.ts lottery()). */
{
  say();
  say("### 4 Main lottery: (a) as now · (b) peaks before graduation only · (c) after graduation, base = first price on the new pool");
  say();
  say(`(a) every token with a trade in minutes ${LOTTERY_RULE.baselineFromMin}–${LOTTERY_RULE.baselineToMin}; (b) the same, peaks only on the pool of the entry price (graduated after minute 15: peaks before graduation; graduated before minute 4: the entry is on the new pool, peaks after; graduated during minutes 4–15: mixed entry, left out); (c) only graduates with a known graduation time and a price after it. "1 in N" only with ≥${LOTTERY_RULE.minHitsForPoint} hits; otherwise k of n.`);
  const lot = pools.filter((p) => LAUNCH_PADS.includes(p.launchpad) && p.minutes.some((m) => m.close != null)).flatMap((p) => {
    const a = lotteryMultiple(p.minutes, p.createdAt);
    if (a === null) return [];
    const from = p.createdAt + LOTTERY_RULE.baselineFromMin * 60, to = p.createdAt + LOTTERY_RULE.baselineToMin * 60;
    const win = p.minutes.filter((m) => m.t >= from && m.t < to && m.close != null && m.volume > 0);
    const vol = win.reduce((s, m) => s + m.volume, 0);
    const entry = win.reduce((s, m) => s + m.close! * m.volume, 0) / vol;
    const at = grads.get(p.address);
    const gMin = at ? Math.floor(Date.parse(at) / 1000 / 60) * 60 : null;
    /* (b) the entry price's own pool: graduated after the entry window → peaks before graduation; graduated before
     * it (entry already on the new pool) → peaks after graduation, as (a); graduated inside it (mixed entry) → left out */
    const mixed = gMin !== null && gMin >= from - 60 && gMin < to;
    const pre = mixed ? null : gMin !== null && gMin < from - 60 ? peakIn(p.minutes, to) : peakIn(p.minutes, to, gMin ?? Infinity);
    let c: number | null = null;
    if (gMin !== null && gMin >= to) {
      const base = p.minutes.filter((m) => m.t > gMin && m.close != null && m.volume > 0).sort((x, y) => x.t - y.t)[0];
      if (base) { const pk = peakIn(p.minutes, base.t + 60); c = pk ? pk.value / base.close! : 0; }
    }
    return [{ p, a, b: mixed ? null : pre ? pre.value / entry : 0, c, graduated: gMin !== null, early: gMin !== null && gMin < to }];
  });
  const cell = (items: Array<{ x: boolean; w: number }>) => { const s = weightedShare(items); const r: Row = { label: "", k: s.k, n: s.n, pct: s.n ? s.pct : null }; return `${oneIn(r)}${s.n ? ` (${pc(r.pct)})` : ""}`; };
  say("| view | n (a) | graduated (of them before minute 15) | 2× (a) | 10× (a) | n (b) | 2× (b) | 10× (b) | n (c) | 2× (c) | 10× (c) |");
  say("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const view of [{ name: "All launches (weighted)", pads: LAUNCH_PADS }, ...LAUNCH_PADS.map((lp) => ({ name: lp, pads: [lp] }))]) {
    const its = lot.filter((i) => view.pads.includes(i.p.launchpad));
    if (!its.length) continue;
    const w = (i: (typeof its)[number]) => (view.pads.length > 1 ? i.p.w : 1);
    const cs = its.filter((i) => i.c !== null), bs = its.filter((i) => i.b !== null);
    say(`| ${view.name} | ${big(its.length)} | ${its.filter((i) => i.graduated).length} (${its.filter((i) => i.early).length}) | ${cell(its.map((i) => ({ x: i.a >= 2, w: w(i) })))} | ${cell(its.map((i) => ({ x: i.a >= 10, w: w(i) })))} | ${big(bs.length)} | ${cell(bs.map((i) => ({ x: i.b! >= 2, w: w(i) })))} | ${cell(bs.map((i) => ({ x: i.b! >= 10, w: w(i) })))} | ${big(cs.length)} | ${cs.length ? cell(cs.map((i) => ({ x: i.c! >= 2, w: w(i) }))) : "–"} | ${cs.length ? cell(cs.map((i) => ({ x: i.c! >= 10, w: w(i) }))) : "–"} |`);
  }
  const moved = lot.filter((i) => i.a >= 2 && i.b !== null && i.b < 2);
  say();
  say(`Tokens that reach 2× under (a) but not under (b) (their 2× came at or after graduation): ${moved.length} of ${lot.filter((i) => i.a >= 2).length}; by launchpad: ${LAUNCH_PADS.map((lp) => `${lp} ${moved.filter((i) => i.p.launchpad === lp).length}`).join(", ")}.`);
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

/* ---------- C PumpSwap sample and odd-price pump.fun graduates (Matej, 7 December 2026; read only, no call) ---------- */
{
  say();
  say("## C PumpSwap sample: which tokens, and the key numbers by group");
  say();
  say('Mint suffix: pump.fun gives its token mints the suffix "pump"; its share among sampled pump.fun curves tells how good a marker it is. Quote = the pool name after " / ". Same pools as the page (daily capture and catch-ups).');
  const pumpMint = (p: Pool) => (mintOf.get(p.address) ?? "").endsWith("pump");
  const quoteSol = (p: Pool) => (p.name ?? "").split(" / ")[1] === "SOL";
  const curves = pools.filter((p) => p.launchpad === "pump-fun"), swaps = pools.filter((p) => p.launchpad === "pumpswap");
  const cShare = curves.filter(pumpMint).length / Math.max(1, curves.length), sShare = swaps.filter(pumpMint).length / Math.max(1, swaps.length);
  say();
  say(`- pump.fun curves with a "pump" mint: ${big(curves.filter(pumpMint).length)} of ${big(curves.length)} (${pc(cShare * 100)})`);
  say(`- PumpSwap pools with a "pump" mint: ${big(swaps.filter(pumpMint).length)} of ${big(swaps.length)} (${pc(sShare * 100)}); quote SOL: ${big(swaps.filter(quoteSol).length)}`);
  say(`- estimate of PumpSwap pools that are pump.fun tokens: ${pc((sShare / Math.max(1e-9, cShare)) * 100)} (share of "pump" mints over the marker's hit rate; an estimate, not a per-pool class)`);
  const curveMints = new Set(curves.map((c) => mintOf.get(c.address)));
  say(`- PumpSwap pools whose pump.fun curve is also sampled: ${big(swaps.filter((s) => curveMints.has(mintOf.get(s.address))).length)}`);
  say();
  say("| group | n | definition | ever alive | alive at 24 h (observed ≥ 24 h) | lottery 2× | lottery 10× |");
  say("|---|---|---|---|---|---|---|");
  const groups: Array<[string, Pool[]]> = [["all PumpSwap", swaps], ['"pump" mint', swaps.filter(pumpMint)], ["other mint", swaps.filter((p) => !pumpMint(p))]];
  for (const [label, g] of groups) {
    const lot = lottery(g, ["pumpswap"]);
    const lk = (i: number) => `${lot.reached[i].k} of ${big(lot.measured)}`;
    for (const def of Object.values(DEFINITIONS)) {
      const items = g.map((p) => ({ p, l: lifetime(p.minutes, p.createdAt, p.observedAt, def) }));
      const ever = items.filter((x) => x.l.everAlive).length;
      const old = items.filter((x) => x.p.observedAt - x.p.createdAt >= 86_400);
      const a24 = old.filter((x) => x.l.everAlive && x.l.hours >= 24).length;
      say(`| ${label} | ${big(g.length)} | ${def.name} | ${ever} of ${big(g.length)} (${pc((ever / Math.max(1, g.length)) * 100)}) | ${a24} of ${big(old.length)} (${pc((a24 / Math.max(1, old.length)) * 100)}) | ${lk(0)} | ${lk(1)} |`);
    }
  }
  say();
  say("## C2 pump.fun lottery (b) and the graduates whose curve prices end below the curve's starting price");
  say();
  const odd = new Set((measured as { rows: Array<{ address: string; completed?: boolean }> }).rows.filter((r) => r.completed === false).map((r) => r.address));
  const gAt = new Map([...grads].flatMap(([a, t]) => (t ? [[a, Date.parse(t) / 1000] as [string, number]] : [])));
  const all = lottery(curves, ["pump-fun"], gAt), without = lottery(curves.filter((p) => !odd.has(p.address)), ["pump-fun"], gAt), only = lottery(curves.filter((p) => odd.has(p.address)), ["pump-fun"], gAt);
  say(`Odd-price graduates (graduation-measured.json, completed = false): ${odd.size}; in the sampled pump.fun pools here: ${curves.filter((p) => odd.has(p.address)).length}.`);
  say();
  say("| pump.fun pools | measured | 2× | 10× | 100× |");
  say("|---|---|---|---|---|");
  for (const [label, l] of [["all (as the page)", all], ["without odd-price graduates", without], ["odd-price graduates only", only]] as const) say(`| ${label} | ${big(l.measured)} | ${l.reached[0].k} | ${l.reached[1].k} | ${l.reached[2].k} |`);
}

const text = lines.join("\n") + "\n";
const out = resolve(import.meta.dirname, "../../out");
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "trait-report.md"), text);
console.log(text);
