import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { openDb } from "./db.ts";
import { launchpadName } from "../../lib/launchpads.ts";
import { lastMonday } from "../../lib/core/week.ts";

/**
 * Independent re-check of the headline numbers (3 December 2026). Everything is recomputed here from the raw tables
 * with plain SQL and loops: no lib/core, no weights.ts, no workspace.ts. Only the rules are shared, written out again
 * from docs/data-audit.md:
 *
 *   alive at a traded minute   in the 24 h up to it: volume >= V and traded minutes >= T, and in the hour up to it
 *                              volume >= V/24
 *   last real trade            the last such minute (+ 60 s); still alive (censored) if within 6 h of the last read
 *   weight                     pages of the window / pages sampled from it (daily: distinct pages of the UTC day of
 *                              capture; backfill and catch-up: ceil(sample / 20), at most all pages, of the pool's own
 *                              window), × stored / measured pools of the group (daily: day of capture; backfill: creation
 *                              day); PumpSwap left out of launches (4 December 2026)
 *   which pools                daily capture and catch-ups only; the 23–30 November rebuild ('backfill') is stored but
 *                              enters no number (4 December 2026): checked below against every count the pages show
 *   minimum alive              a curve point, a median, "alive 24 h if alive 1 h" or an "alive at" share is shown only
 *                              with at least 5 tokens alive (and observed) at that age; otherwise "–" (4 December 2026)
 *
 * Then it compares with what the pages show (workspace_cache) and prints: page | independent | difference. It also
 * prints 15 sampled tokens (5 never alive, 5 dead, 5 alive, strict) with GeckoTerminal links to check by hand.
 *
 *   npx tsx scripts/pulse/audit.ts [--seed N]
 */
const RULES = { default: { v: 500, t: 10 }, strict: { v: 5_000, t: 25 } } as const;
type Def = keyof typeof RULES;

const db = await openDb();
const pools = await db.all<{ address: string; token_address: string; name: string; launchpad: string; created_at: string; captured_at: string; capture_window: string | null; age_hours_at_capture: number | null; capture_kind: string; cohort_day: string; sample_pages_total: number | null; sample_page: number | null; migrated_pool: string | null; curve_completed: number | null; observed_at: string | null; fetched_pools: string | null; info_status: number | null; gt_score: number | null; top10_pct: number | null; dev_holding_pct: number | null; has_developer: number | null; websites: string | null; twitter_handle: string | null; telegram_handle: string | null; discord_url: string | null }>(
  `SELECT p.address, p.token_address, p.name, p.launchpad, p.created_at, p.captured_at, p.capture_window, p.age_hours_at_capture, p.capture_kind, p.cohort_day, p.sample_pages_total, p.sample_page, p.migrated_pool, p.curve_completed,
          p.info_status, p.gt_score, p.top10_pct, p.dev_holding_pct, p.has_developer, p.websites, p.twitter_handle, p.telegram_handle, p.discord_url,
          f.observed_at, f.pools AS fetched_pools
     FROM pools p LEFT JOIN lifetime_fetch f ON f.address = p.address`
);
const candles = new Map<string, Array<[number, number]>>();
/* minutes with a price: [t, volume, close] (prices recorded from 2 December 2026) */
const priced = new Map<string, Array<[number, number, number]>>();
for (const r of await db.all<{ address: string; t: number; volume: number; close: number | null }>("SELECT address, t, volume, close FROM ohlcv_minutes ORDER BY address, t")) {
  const list = candles.get(r.address) ?? [];
  list.push([Number(r.t), Number(r.volume)]);
  candles.set(r.address, list);
  if (r.close !== null) {
    const p = priced.get(r.address) ?? [];
    p.push([Number(r.t), Number(r.volume), Number(r.close)]);
    priced.set(r.address, p);
  }
}
const cache = new Map((await db.all<{ key: string; payload: string }>("SELECT key, payload FROM workspace_cache")).map((r) => [r.key, JSON.parse(r.payload)]));
/* chasing the pump (7 December 2026): the first traded minute with a price, and graduation times */
const firstOpenRows = (await db.all<{ address: string; t: number; open: number | null }>("SELECT address, t, open FROM ohlcv_minutes WHERE open IS NOT NULL AND volume > 0 ORDER BY address, t")).reverse();
/* new-pool liquidity (7 December 2026): every graduate, latest non-null snapshot of the destination, else the read at lookup */
const liqGrads = await db.all<{ address: string; launchpad: string; reserve_usd: number | null }>("SELECT g.address, p.launchpad, g.reserve_usd FROM graduations g JOIN pools p ON p.address = g.address WHERE p.launchpad != 'pumpswap' AND p.capture_kind != 'backfill'");
const liqSnaps = await db.all<{ address: string; reserve_usd: number | null; day: string }>("SELECT address, reserve_usd, day FROM snapshots WHERE source_pool IS NOT NULL AND source_pool != address AND missing = 0 AND reserve_usd IS NOT NULL ORDER BY day");
const gradRows = await db.all<{ address: string; migrated_created_at: string | null }>("SELECT address, migrated_created_at FROM graduations WHERE migrated_created_at IS NOT NULL");
/* catch-up runs, for the spans of old catch-up windows (Today's sample, 8 December 2026) */
const catchupRuns = await db.all<{ started_at: string; note: string | null }>("SELECT started_at, note FROM runs WHERE job = 'capture-catchup' ORDER BY started_at");
/* Insight of the day (8 December 2026): Meteora DBC graduations (minutes to graduate), and the age at the newest read of
 * each pool's graduation status (Token Info at capture, or a later snapshot) for pump.fun's graduation share */
const dbcGrads = await db.all<{ created_at: string; migrated_created_at: string }>("SELECT p.created_at, g.migrated_created_at FROM graduations g JOIN pools p ON p.address = g.address WHERE p.launchpad = 'meteora-dbc' AND p.capture_kind != 'backfill' AND g.migrated_created_at IS NOT NULL");
const statusRows = await db.all<{ address: string; snap: number | null }>("SELECT address, MAX(age_hours) AS snap FROM snapshots GROUP BY address");
/* SOL ETF (8 December 2026): the stored SoSoValue rows */
const etfTickers = (await db.all<{ ticker: string }>("SELECT ticker FROM etf_funds")).map((r) => r.ticker);
const etfFundRows = await db.all<{ ticker: string; date: string; net_inflow: number | null; net_assets: number | null }>("SELECT ticker, date, net_inflow, net_assets FROM etf_fund_days");
const etfSummaryRows = await db.all<{ date: string; total_net_inflow: number | null; total_net_assets: number | null }>("SELECT date, total_net_inflow, total_net_assets FROM etf_summary_days");
await db.close();
/* daily capture and catch-ups only; the rebuild stays stored, so every count below is checked against both */
const HEADLINE = new Set(["daily", "catchup"]);
const used = pools.filter((p) => HEADLINE.has(p.capture_kind));
const rebuilt = pools.filter((p) => !HEADLINE.has(p.capture_kind));
const MIN_ALIVE = 5;

/* ---------- the rule, written again ---------- */
type Life = { hours: number; alive: boolean; ever: boolean; last: number };
function life(address: string, created: number, observed: number, def: Def): Life {
  const c = candles.get(address) ?? [];
  const { v, t } = RULES[def];
  /* prefix sums of volume, so a window sum is two lookups */
  const pre = [0];
  for (const [, vol] of c) pre.push(pre[pre.length - 1] + vol);
  /* first index with time > x (binary search) */
  const after = (x: number) => { let lo = 0, hi = c.length; while (lo < hi) { const m = (lo + hi) >> 1; if (c[m][0] > x) hi = m; else lo = m + 1; } return lo; };
  let last = -1;
  for (let i = 0; i < c.length; i++) {
    const from24 = after(c[i][0] - 86_400), from1 = after(c[i][0] - 3_600);
    const vol24 = pre[i + 1] - pre[from24], minutes24 = i + 1 - from24, vol1 = pre[i + 1] - pre[from1];
    if (vol24 >= v && minutes24 >= t && vol1 >= v / 24) last = c[i][0] + 60;
  }
  if (last >= 0 && last >= observed - 6 * 3_600) return { hours: (observed - created) / 3_600, alive: true, ever: true, last };
  return { hours: last < 0 ? 0 : Math.max(0, (last - created) / 3_600), alive: false, ever: last >= 0, last };
}
/* alive (and observed) at t, and state known at t */
const aliveAt = (l: Life, t: number) => l.ever && (l.hours > t || (l.alive && l.hours >= t));
const knownAt = (l: Life, t: number) => !l.alive || l.hours >= t;
const aliveCount = (items: Array<{ l: Life }>, t: number) => items.filter((x) => aliveAt(x.l, t)).length;
/* a number with fewer than MIN_ALIVE tokens alive behind it is not shown: null here, "–" on the page */
const gate = <T,>(n: number, v: T) => (n >= MIN_ALIVE ? v : null);

/* ---------- weights ---------- */
const measured = used.filter((p) => p.observed_at);
/* a catch-up in absolute time (8 December 2026) is its own window, dated by its middle */
const midDay = (span: string) => { const [a, b] = span.split("/").map(Date.parse); return new Date((a + b) / 2).toISOString().slice(0, 10); };
const windowOf = (p: (typeof pools)[number]) => (p.capture_kind === "daily" ? `daily|${p.captured_at.slice(0, 10)}` : p.capture_kind === "catchup" && p.capture_window ? `catchup|${midDay(p.capture_window)}|${p.capture_window}` : `${p.capture_kind}|${p.cohort_day}`);
/* Today's sample (8 December 2026): every daily and catch-up window ending in the 24 h before the newest window's end,
 * among measured launches. Spans written again: capture_window; an old daily window the 24 h before its first capture;
 * an old catch-up the run's "window A-Bh" before the run that started last before its first capture. */
const recentKeys = (list: Array<(typeof pools)[number]>) => {
  const by = new Map<string, Array<(typeof pools)[number]>>();
  for (const p of list) if (p.launchpad !== "pumpswap" && (p.capture_kind === "daily" || p.capture_kind === "catchup")) (by.get(windowOf(p)) ?? by.set(windowOf(p), []).get(windowOf(p))!).push(p);
  const spans: Array<{ key: string; from: number; to: number }> = [];
  for (const [key, g] of by) {
    const cw = g.find((p) => p.capture_window)?.capture_window;
    const first = g.map((p) => p.captured_at).sort()[0];
    if (cw) { const [a, b] = cw.split("/").map(Date.parse); spans.push({ key, from: a, to: b }); continue; }
    if (key.startsWith("daily|")) { spans.push({ key, from: Date.parse(first) - 86_400_000, to: Date.parse(first) }); continue; }
    const run = [...catchupRuns].reverse().find((r) => r.started_at <= first);
    const m = /window (\d+)-(\d+)h/.exec(run?.note ?? "");
    if (run && m) { const t = Date.parse(run.started_at); spans.push({ key, from: t - Number(m[2]) * 3_600_000, to: t - Number(m[1]) * 3_600_000 }); }
  }
  if (!spans.length) return { keys: new Set<string>(), hours: 0, end: null as number | null };
  const end = Math.max(...spans.map((x) => x.to)), chosen = spans.filter((x) => x.to > end - 86_400_000);
  return { keys: new Set(chosen.map((x) => x.key)), hours: (end - Math.min(...chosen.map((x) => x.from))) / 3_600_000, end: end as number | null };
};
/* every stored pool counts for the pages sampled; measured pools stand in for the not yet measured ones */
const groups = new Map<string, { stored: number; measured: number; pages: number; sampled: Set<number> }>();
for (const p of used) {
  const key = windowOf(p) + "|" + p.launchpad;
  const g = groups.get(key) ?? { stored: 0, measured: 0, pages: 0, sampled: new Set<number>() };
  g.stored += 1;
  if (p.observed_at) g.measured += 1;
  g.pages = Math.max(g.pages, p.sample_pages_total ?? 0);
  if (p.sample_page !== null) g.sampled.add(Number(p.sample_page));
  groups.set(key, g);
}
/* pools sampled per window, written again from capture.ts: backfill (1 December 2026) and daily/catch-up */
const SAMPLE_BACKFILL: Record<string, number> = { "pump-fun": 50, pumpswap: 30 };
/* the daily sample by the UTC day it started (6 December 2026: pump.fun 1,800, Raydium LaunchLab every page); a catch-up
 * window is weighted with the one in force when it was captured */
const SAMPLE_DAILY_BEFORE_6_DEC: Record<string, number> = { "pump-fun": 900, pumpswap: 550, "meteora-dbc": 150, "raydium-launchlab": 150, "bags-fm": 150 };
const SAMPLE_DAILY_FROM_6_DEC: Record<string, number> = { "pump-fun": 1800, pumpswap: 550, "meteora-dbc": 150, "raydium-launchlab": Infinity, "bags-fm": 150 };
const sampleDaily = (capturedAt: string) => (capturedAt.slice(0, 10) >= "2026-12-06" ? SAMPLE_DAILY_FROM_6_DEC : SAMPLE_DAILY_BEFORE_6_DEC);
const weight = (p: (typeof pools)[number]) => {
  const g = groups.get(windowOf(p) + "|" + p.launchpad)!;
  const own = p.sample_pages_total ?? 0;
  /* a daily window: its distinct pages; a backfill or catch-up window: ceil(sample / 20) pages, at most all of them */
  const wanted = p.capture_kind === "backfill" ? SAMPLE_BACKFILL[p.launchpad] ?? 10 : sampleDaily(p.captured_at)[p.launchpad] ?? 100;
  const sampled = p.capture_kind === "daily" ? g.sampled.size : Math.min(own, Math.ceil(wanted / 20));
  const each = sampled ? Math.max(1, (p.capture_kind === "daily" ? g.pages : own) / sampled) : Math.max(g.pages * 20, g.stored) / g.stored;
  return (each * g.stored) / g.measured;
};

/* ---------- Kaplan–Meier, weighted, written again ---------- */
function km(items: Array<{ l: Life; w: number }>, at: number) {
  const times = [...new Set(items.filter((x) => !x.l.alive).map((x) => x.l.hours))].sort((a, b) => a - b);
  let s = 1;
  for (const time of times) {
    if (time > at) break;
    let risk = 0, died = 0;
    for (const x of items) {
      if (x.l.hours >= time) risk += x.w;
      if (!x.l.alive && x.l.hours === time) died += x.w;
    }
    s *= 1 - died / risk;
  }
  return s;
}
function kmMedian(items: Array<{ l: Life; w: number }>) {
  const times = [...new Set(items.filter((x) => !x.l.alive).map((x) => x.l.hours))].sort((a, b) => a - b);
  let s = 1;
  for (const time of times) {
    let risk = 0, died = 0;
    for (const x of items) {
      if (x.l.hours >= time) risk += x.w;
      if (!x.l.alive && x.l.hours === time) died += x.w;
    }
    s *= 1 - died / risk;
    if (s <= 0.5) return time;
  }
  return null;
}

const rows: Array<[string, number | null, number | null, string]> = [];
/* breaks of the minimum-alive rule and rebuilt pools found in a number: each sets exit code 1 */
const rule: string[] = [];
const leaks: string[] = [];
/* wording the strict pages must show (checked with --page) */
const expect: Array<{ path: string; must: string[]; mustNot: string[]; what: string; def?: Def }> = [];
const add = (label: string, page: number | null | undefined, mine: number | null, unit = "") => rows.push([label, page ?? null, mine, unit]);
/* Insight of the day candidates, written again (8 December 2026): `${def}|${id}` → the sentence the card must show */
const ins = new Map<string, { highlight: string; text: string }>();
const insBig = (v: number) => Math.round(v).toLocaleString("en-US");
const insPc = (v: number) => (v === 0 ? "0%" : v < 0.995 ? `${v.toFixed(2)}%` : v < 9.95 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);
const bothDefs = (id: string, v: { highlight: string; text: string }) => { for (const d of ["strict", "default"]) ins.set(`${d}|${id}`, v); };

for (const def of ["strict", "default"] as Def[]) {
  const launches = measured.filter((p) => p.launchpad !== "pumpswap");
  const items = launches.map((p) => ({ p, w: weight(p), l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
  const sw = items.reduce((s, x) => s + x.w, 0);
  const s = cache.get(`survival:${def}`);
  /* page value or null (a point left out, or null in the cache, is "–" on the page) */
  const point = (h: number) => { const p = s?.all.points.find((x: { hours: number }) => x.hours === h); return p ? p.survival * 100 : null; };
  const x100 = (v: number | null | undefined) => (v === null || v === undefined ? null : v * 100);
  /* Method "At a glance" (8 December 2026): the sampled count is the measured new launches, PumpSwap left out */
  add(`${def}: new launches sampled`, s?.launches, launches.length, "");
  if (def === "strict") expect.push({ path: "/method", what: "Method: at a glance", must: ["At a glance", `${launches.length.toLocaleString("en-US")} new tokens sampled`, "1 Dec 2026, daily capture", "daily, 18:17 UTC via Vercel Cron", "Strict or Loose: which should I use?", "How are the numbers checked?", "What changed along the way?", "Glossary"], mustNot: [", PumpSwap<", "<b>PumpSwap,", ", PumpSwap, ", "nav-label\">Method<"] });
  add(`${def}: ever alive, new launches, weighted (%)`, s?.all.everAlivePct, (items.filter((x) => x.l.ever).reduce((a, x) => a + x.w, 0) / sw) * 100, "%");
  for (const h of [1, 24, 72, 168]) add(`${def}: alive at ${h} h (KM, %; "–" under ${MIN_ALIVE} alive: ${aliveCount(items, h)})`, point(h), gate(aliveCount(items, h), km(items, h) * 100), "%");
  const s1 = km(items, 1), a24 = aliveCount(items, 24);
  add(`${def}: alive at 24 h if alive at 1 h (%, Survival headline; ${a24} alive at 24 h)`, x100(s?.killZone.all.conditional24h[0].p24GivenX), gate(a24, (km(items, 24) / s1) * 100), "%");
  add(`${def}: (small column) vs launch (×)`, s?.killZone.all.conditional24h[0].times, gate(a24, 1 / s1), "×");
  add(`${def}: tokens alive at 24 h (for "k so far")`, s?.killZone.all.alive24, a24, "");
  /* Survival KPI "Alive at 7 d" (12 December 2026): plain k of n, n = new tokens read at least 7 d after launch */
  {
    const old = items.filter((x) => (Date.parse(x.p.observed_at!) - Date.parse(x.p.created_at)) / 3_600_000 >= 168);
    const k7 = aliveCount(old, 168);
    add(`${def}: alive at 7 d, plain (k)`, s?.all.plain?.[168]?.[0], k7, "");
    add(`${def}: alive at 7 d, plain (n, read >= 7 d)`, s?.all.plain?.[168]?.[1], old.length, "");
    if (def === "strict" && old.length) expect.push({ path: "/survival", what: "KPI Alive at 7 d: k of n", must: ["Alive at 7 d", `${k7.toLocaleString("en-US")} of ${old.length.toLocaleString("en-US")}`, "tokens old enough lived 7 days"], mustNot: ["Alive at 3 d", "log time"] });
  }
  const ever = items.filter((x) => x.l.ever);
  const med0 = kmMedian(ever);
  const med = med0 !== null && aliveCount(ever, med0) >= MIN_ALIVE ? med0 : null;
  add(`${def}: median lifetime, ever alive (KM, h; "–" under ${MIN_ALIVE} alive at it)`, s?.killZone.all.deathQuartilesAmongAlive[1], med, "h");
  if (def === "strict") {
    /* the Survival cards say how many tokens there are so far when a number is not shown */
    for (const [h, label] of [[24, "Alive at 24 h"]] as const) {
      const n = aliveCount(items, h);
      if (n < MIN_ALIVE) expect.push({ path: "/survival", what: `${label}: too few (${n})`, must: [`too few tokens observed this long yet (${n} so far)`], mustNot: [] });
    }
    if (a24 < MIN_ALIVE) expect.push({ path: "/survival", what: "alive 24 h if alive 1 h: too few", must: [`too few tokens observed this long yet (${a24} so far)`, "Alive 1 h → 24 h"], mustNot: ["Alive at 1 h → 0"] });
  }
  /* kill zone: a bin is "not yet" when fewer than MIN_ALIVE ever-alive tokens are alive at its start */
  const BINS_FROM = [0, 5 / 60, 0.25, 1, 3, 6, 12, 24, 72, 168];
  (s?.killZone.all.histogram ?? []).forEach((b: { label: string; tooFew?: boolean }, i: number) => {
    const lo = BINS_FROM[i];
    const expected = lo > 0 && aliveCount(ever, lo) < MIN_ALIVE;
    if (!!b.tooFew !== expected) rule.push(`${def} kill zone ${b.label}: page tooFew=${!!b.tooFew}, independent ${expected} (${aliveCount(ever, lo)} alive)`);
  });
  /* the old wording (median among the dead only), for B */
  const dead = ever.filter((x) => !x.l.alive).map((x) => x.l.hours).sort((a, b) => a - b);
  add(`${def}: (info) plain median among dead only (h)`, null, dead.length ? dead[Math.floor(dead.length / 2)] : null, "h");
  add(`${def}: deaths observed, new launches`, s?.killZone.all.deathsObserved, dead.length, "");
  add(`${def}: ever alive, new launches (pools)`, s?.killZone.all.everAlive, ever.length, "");
  /* pump.fun never alive (pools at least 24 h old when read), unweighted */
  const pf = measured.filter((p) => p.launchpad === "pump-fun" && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 86_400_000);
  const never = pf.filter((p) => !life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).ever).length;
  add(`${def}: pump.fun never alive (%)`, s?.neverAlive.find((r: { launchpad: string }) => r.launchpad === "pump-fun")?.pct, (never / pf.length) * 100, "%");
  /* insight candidates from these numbers: n >= 30 for a plain share, 5 alive behind a share of the alive */
  if (pf.length >= 30) ins.set(`${def}|never-alive`, { highlight: `${Math.round((never / pf.length) * 100)}%`, text: "of new pump.fun tokens never get a real market" });
  if (a24 >= MIN_ALIVE) ins.set(`${def}|first-hour`, { highlight: `${((km(items, 24) / s1) * 100).toFixed(1)}%`, text: "of new tokens still alive at 1 h are alive at 24 h" });
  if (med !== null) ins.set(`${def}|median-life`, { highlight: med < 1 ? `${Math.round(med * 60)} min` : `${med.toFixed(1)} h`, text: "is the median lifetime of a new token that ever had a real market" });
  if (ever.length >= MIN_ALIVE) ins.set(`${def}|ever-alive`, { highlight: `${((ever.reduce((a, x) => a + x.w, 0) / sw) * 100).toFixed(1)}%`, text: "of new Solana tokens ever had a real market" });
  /* today's sample (Overview): the windows of the last ~24 h, launches, observed >= 1 h */
  const recent = recentKeys(launches).keys;
  const today = items.filter((x) => recent.has(windowOf(x.p)) && Date.parse(x.p.observed_at!) - Date.parse(x.p.created_at) >= 3_600_000);
  const o = cache.get(`overview:${def}`)?.cohort;
  add(`${def}: sample today, n (Overview)`, o?.eligible1h, today.length, "");
  add(`${def}: sample today, alive 1 h (pools)`, o?.alive1h, today.filter((x) => x.l.hours > 1).length, "");
  add(`${def}: sample today, alive 1 h weighted (%; "–" under ${MIN_ALIVE})`, o?.alive1hPct, gate(today.filter((x) => x.l.hours > 1).length, (today.filter((x) => x.l.hours > 1).reduce((a, x) => a + x.w, 0) / today.reduce((a, x) => a + x.w, 0)) * 100), "%");
  /* Degen Index part on the Overview: alive at 24 h in each daily window, among pools observed >= 24 h */
  for (const w of cache.get(`degen:${def}`)?.windows ?? []) {
    const day = String(w.window).split("|")[1];
    const n = launches.filter((p) => p.capture_kind === "daily" && p.captured_at.slice(0, 10) === day && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 86_400_000)
      .filter((p) => life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).hours > 24).length;
    add(`${def}: degen ${day} tokens alive at 24 h`, w.alive24k, n, "");
    if ((w.alive24hShare !== null) !== (n >= MIN_ALIVE)) rule.push(`${def} degen ${day}: share ${w.alive24hShare === null ? "hidden" : "shown"} with ${n} alive at 24 h`);
  }
}

/* launches per day: from SQL directly */
{
  const sums = new Map<string, number>();
  for (const [key, g] of groups) {
    const cut = key.lastIndexOf("|"), win = key.slice(0, cut), lp = key.slice(cut + 1);
    if (lp === "pumpswap") continue;
    sums.set(win, (sums.get(win) ?? 0) + Math.max(g.pages * 20, g.measured));
  }
  const daily = [...sums.entries()].filter(([k]) => k.startsWith("daily|")).sort();
  const rk = recentKeys(measured).keys;
  add("launches indexed, windows of the last ~24 h (Overview)", cache.get("overview:strict")?.cohort?.launchesPerDay, rk.size ? [...rk].reduce((a, k) => a + (sums.get(k) ?? 0), 0) : null, "");
  const mean = daily.reduce((s, [, v]) => s + v, 0) / daily.length;
  const league = cache.get("league:strict")?.rows.reduce((s: number, r: { launchesPerDay: number | null }) => s + (r.launchesPerDay ?? 0), 0);
  add("launches indexed / day, mean of daily captures (League sum)", league, mean, "");
  const etfMean = (() => { const w = (cache.get("launches")?.windows ?? []).filter((x: { kind: string }) => x.kind === "daily"); return w.length ? w.reduce((s: number, x: { launches: number }) => s + x.launches, 0) / w.length : null; })();
  add("launches indexed / day, mean (SOL ETF page)", etfMean, mean, "");
}

/* ---------- Wilson 95 % interval, written again ---------- */
function wilsonPct(p: number, n: number) {
  const z = 1.96, z2 = z * z;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, mid - half) * 100, high: Math.min(1, mid + half) * 100 };
}
/* weighted share: Σw(hit)/Σw, interval on Kish's effective n = (Σw)² / Σw² */
function share(items: Array<{ hit: boolean; w: number }>) {
  let sw = 0, sw2 = 0, hit = 0;
  for (const x of items) { sw += x.w; sw2 += x.w * x.w; if (x.hit) hit += x.w; }
  const p = hit / sw, nEff = (sw * sw) / sw2;
  return { pct: p * 100, nEff, ...wilsonPct(p, nEff), k: items.filter((x) => x.hit).length, n: items.length };
}

/* ---------- lottery, written again (rule from docs/data-audit.md and the Method page) ----------
 * baseline: volume-weighted close of the traded minutes 5–15 after launch (none: token left out)
 * peak:     over the minutes from minute 15 on, for each minute with >= 50 $ volume, the lower close of it and the next
 *           priced minute; the highest such value
 * New launches only (no PumpSwap), weighted by launches; the main cards and the "All launches" row are this one set. */
/* What the pages must show for a weighted level (rule of 3 December 2026, written again): from 5 tokens "1 in N";
 * 1–4 tokens "k token(s) of n measured" and "at best about 1 in {CI end}", never the point estimate; 0 tokens
 * "none of n" and "at best 1 in {CI end}". Checked on the live pages with --page <url>. */
const MIN_POINT = 5;
const big = (v: number) => Math.round(v).toLocaleString("en-US");
/* 7 December 2026: peaks only on the pool of the entry price. Graduation minute g (graduations.migrated_created_at):
 * g at or after minute 15 → peaks before g; g before minute 4 → the entry is on the new pool, peaks from minute 15;
 * g in minutes 4–15 → mixed entry, left out. "after graduation": graduates with g ≥ minute 15, base = first close after
 * the minute g, peaks from the minute after that base. PumpSwap pools have no graduation of their own. */
const gradAtAll = new Map(gradRows.map((r) => [r.address, Date.parse(r.migrated_created_at!) / 1000]));
function peakIn(c: Array<[number, number, number]>, from: number, until: number) {
  const later = c.filter(([t]) => t >= from && t < until);
  let peak = 0;
  for (let i = 0; i + 1 < later.length; i++) if (later[i][1] >= 50) peak = Math.max(peak, Math.min(later[i][2], later[i + 1][2]));
  return peak;
}
function lotteryOf(p: (typeof measured)[number]): { kind: "none" | "mixed" } | { kind: "ok"; m: number; after: number | null } {
  const c = priced.get(p.address)!;
  const t0 = Date.parse(p.created_at) / 1000;
  let vol = 0, value = 0;
  for (const [t, v, close] of c) if (t >= t0 + 300 && t < t0 + 900 && v > 0) { vol += v; value += v * close; }
  if (!vol) return { kind: "none" };
  const raw = p.launchpad === "pumpswap" ? undefined : gradAtAll.get(p.address);
  const g = raw !== undefined && raw >= t0 ? Math.floor(raw / 60) * 60 : null;
  if (g !== null && g >= t0 + 240 && g < t0 + 900) return { kind: "mixed" };
  const m = peakIn(c, t0 + 900, g !== null && g >= t0 + 900 ? g : Infinity) / (value / vol);
  let after: number | null = null;
  if (g !== null && g >= t0 + 900) {
    const base = c.find(([t, v]) => t > g && v > 0);
    if (base) after = peakIn(c, base[0] + 60, Infinity) / base[2];
  }
  return { kind: "ok", m, after };
}
function lotterySet(from: number, to: number, keep = (lp: string) => lp !== "pumpswap") {
  const items: Array<{ m: number; w: number }> = [];
  const after: Array<{ m: number; w: number }> = [];
  let pricedPools = 0, mixed = 0;
  for (const p of measured.filter((x) => keep(x.launchpad))) {
    const t0 = Date.parse(p.created_at) / 1000;
    if (t0 < from || t0 >= to) continue;
    if (!priced.get(p.address)?.length) continue;
    pricedPools += 1;
    const r = lotteryOf(p);
    if (r.kind === "mixed") mixed += 1;
    if (r.kind !== "ok") continue;
    items.push({ m: r.m, w: weight(p) });
    if (r.after !== null) after.push({ m: r.after, w: weight(p) });
  }
  return Object.assign(items, { after, pricedPools, mixed });
}

{
  const items = lotterySet(-Infinity, Infinity);
  const pricedPools = items.pricedPools;
  const page = cache.get("odds:strict")?.lottery?.[0];
  add("lottery: with prices, new launches (pools)", page?.priced, pricedPools, "");
  add("lottery: measured (traded in minutes 5–15, entry on one pool)", page?.measured, items.length, "");
  add("lottery: graduated in minutes 4–15, left out", page?.mixedEntry, items.mixed, "");
  expect.push({ path: "/odds", what: "Q&A: how the odds are measured", must: [`${big(items.length)} tokens still traded in that window; ${big(pricedPools - items.length - items.mixed)} of ${big(pricedPools)} with prices did not`, ...(items.mixed ? [`${big(items.mixed)} tokens graduated during minutes 4–15`] : [])], mustNot: [] });
  /* Q&A "What happens to the price at graduation?": tokens measured that double when every peak counts, and of them
   * those that double only at graduation or after it (not on the pool of the entry price); counts, not weighted */
  {
    const dbl = (keep: (lp: string) => boolean) => {
      let doubled = 0, atGrad = 0;
      for (const p of measured.filter((x) => keep(x.launchpad) && priced.get(x.address)?.length)) {
        const r = lotteryOf(p);
        if (r.kind !== "ok") continue;
        const c = priced.get(p.address)!, t0 = Date.parse(p.created_at) / 1000;
        let vol = 0, value = 0;
        for (const [t, v, close] of c) if (t >= t0 + 300 && t < t0 + 900 && v > 0) { vol += v; value += v * close; }
        if (peakIn(c, t0 + 900, Infinity) / (value / vol) < 2) continue;
        doubled += 1;
        if (r.m < 2) atGrad += 1;
      }
      return { doubled, atGrad };
    };
    const qOf = (lp: string | null) => cache.get("odds:strict")?.doublesAtGraduation?.find((x: { launchpads: string[] }) => (lp === null ? x.launchpads.length > 1 : x.launchpads.length === 1 && x.launchpads[0] === lp));
    const pf = dbl((lp) => lp === "pump-fun"), al = dbl((lp) => lp !== "pumpswap"), dbc = dbl((lp) => lp === "meteora-dbc");
    add("Q&A graduation: pump.fun tokens that double (every peak)", qOf("pump-fun")?.doubled, pf.doubled, "");
    add("Q&A graduation: pump.fun, only at graduation or after", qOf("pump-fun")?.atGraduation, pf.atGrad, "");
    add("Q&A graduation: all launches that double", qOf(null)?.doubled, al.doubled, "");
    add("Q&A graduation: all launches, only at graduation or after", qOf(null)?.atGraduation, al.atGrad, "");
    add("Q&A graduation: Meteora DBC, only at graduation or after", qOf("meteora-dbc")?.atGraduation, dbc.atGrad, "");
    if (al.doubled) expect.push({ path: "/odds", what: "Q&A: what happens at graduation", must: ["What happens to the price at graduation?", `Of the ${big(pf.doubled)} pump.fun tokens that doubled from their entry price when every peak counts, ${big(pf.atGrad)} did so only at graduation or after it. Across all launchpads it is ${big(al.atGrad)} of ${big(al.doubled)}`], mustNot: ["Why do so many doubles happen at graduation?"] });
  }
  /* after graduation (all launches, weighted): counts and the wording rule */
  add("lottery after graduation: graduates measured", page?.after?.measured, items.after.length, "");
  for (const x of [2, 10]) {
    const s = share(items.after.map((i) => ({ hit: i.m >= x, w: i.w })));
    add(`lottery after graduation ${x}×: tokens that got there`, page?.after?.reached?.find((y: { multiple: number }) => y.multiple === x)?.k, s.k, "");
  }
  for (const x of [2, 10, 100, 1000]) {
    const s = share(items.map((i) => ({ hit: i.m >= x, w: i.w })));
    const r = page?.reached.find((y: { multiple: number }) => y.multiple === x);
    add(`lottery ${x}×: tokens that got there`, r?.k, s.k, "");
    if (x === 2 && s.k >= MIN_POINT) bothDefs("lottery-2x", { highlight: `1 in ${insBig(100 / s.pct)}`, text: "new tokens doubled from their price at minutes 5–15 (before graduation)" });
    add(`lottery ${x}×: 1 in N (weighted)`, r?.oneIn ?? null, s.k ? 100 / s.pct : null, "1in");
    add(`lottery ${x}×: best case 1 in N (CI end)`, r?.oneInLow ?? null, s.high ? 100 / s.high : null, "1in");
  }
  /* Odds page (main cards and the "All launches" row), independent of the cache */
  for (const x of [2, 10, 100, 1000]) {
    const s = share(items.map((i) => ({ hit: i.m >= x, w: i.w })));
    const end = big(100 / s.high);
    if (s.k >= MIN_POINT) expect.push({ path: "/odds", what: `${x}×: point estimate`, must: [`1 in ${big(100 / s.pct)}`], mustNot: [] });
    else if (s.k) expect.push({ path: "/odds", what: `${x}×: ${s.k} token(s), no point estimate`, must: [`${s.k} of ${big(items.length)}`, `no better than about 1 in ${end}`], mustNot: [`1 in ${big(100 / s.pct)}<`, `1 in ${big(100 / s.pct)}"`] });
    else expect.push({ path: "/odds", what: `${x}×: none`, must: [`none of ${big(items.length)}`, `no better than about 1 in ${end}`], mustNot: [] });
  }
  {
    const rare = [1000, 100, 10, 2].find((x) => share(items.map((i) => ({ hit: i.m >= x, w: i.w }))).k > 0);
    if (rare) expect.push({ path: "/odds", what: `violet card: rarest level reached (${rare}×)`, must: [`data-rarest="true"><span class="dz-kpi-label" style="display:inline-flex;align-items:center;gap:6px">Chance of ${rare.toLocaleString("en-US")}×`], mustNot: [] });
  }
  /* Ladder rows, one launchpad each (unweighted; the PumpSwap sample is not shown, 7 December 2026): the same wording rule, short form */
  for (const lp of [...new Set(measured.map((p) => p.launchpad))].filter((x) => x !== "pumpswap").sort()) {
    const set = lotterySet(-Infinity, Infinity, (x) => x === lp);
    if (!set.length) continue;
    const row = cache.get("odds:strict")?.lottery?.find((l: { launchpads: string[] }) => l.launchpads.length === 1 && l.launchpads[0] === lp);
    add(`ladder ${lp}: measured`, row?.measured, set.length, "");
    add(`ladder ${lp}: after graduation, graduates`, row?.after?.measured ?? 0, lp === "pumpswap" ? 0 : set.after.length, "");
    for (const x of [2, 10]) add(`ladder ${lp} after graduation ${x}×: k`, row?.after?.reached?.find((y: { multiple: number }) => y.multiple === x)?.k ?? 0, lp === "pumpswap" ? 0 : share(set.after.map((i) => ({ hit: i.m >= x, w: 1 }))).k, "");
    for (const x of [2, 10, 100, 1000]) add(`ladder ${lp} ${x}×: k`, row?.reached?.find((y: { multiple: number }) => y.multiple === x)?.k ?? 0, share(set.map((i) => ({ hit: i.m >= x, w: 1 }))).k, "");
    /* the cell (13 December 2026, Matej): on top "1 in N" from 5 tokens, else "k of n", "none of n" at 0; below always k of n */
    for (const x of [2, 10, 100, 1000]) {
      const c = share(set.map((i) => ({ hit: i.m >= x, w: 1 })));
      const top = c.k >= 5 ? `1 in ${big(100 / c.pct)}` : c.k ? `${big(c.k)} of ${big(set.length)}` : `none of ${big(set.length)}`;
      expect.push({ path: "/odds", def: "strict", what: `ladder cell ${lp} ${x}×`, must: [`>${top}</b>`, `<span class="mono">${big(c.k)} of ${big(set.length)}</span>`], mustNot: [] });
    }
  }
  /* the lower part of Odds (12 December 2026): tabs, then a closed "More" that holds launch hour, after graduation,
   * developer share; 13 December 2026 (Matej): the ladder by launchpad is back above the tabs, "Which launchpad?" gone */
  /* 13 December 2026 (Matej): no "More"; Launch hour, After graduation and Developer wallet share are cards under the
   * tabs; the buying-late tab opens with a question and plain band names; bars stand on a labelled axis; the whole GT
   * Score text is in the Q&A */
  expect.push({ path: "/odds", what: "ladder, two tabs, cards under them", must: ["<h3>Lottery ladder by launchpad</h3>", "Does buying late pay?", "What goes with survival?", "You buy at minutes 5–15. Does the price you pay double later?", "<h3>Does the launch hour matter?</h3>", "<h3>Does the price keep rising after graduation?</h3>", "<h3>Does it matter how much the developer holds?</h3>", 'class="od-axis"', "What is the GT Score?", "Momentum, not advice.", "the share that ever had a real market changes by hour"], mustNot: ["Which launchpad?", "More: launch hour", "2–5× above first price", "below first price<", "<h3>Launch hour</h3>", "too few graduates yet (a row needs"] });
  /* 13 December 2026 (Matej, a round for clarity): bars on a fixed 0–100 % axis (the trait blocks render on a tab click,
   * so their question titles are not in the server HTML; the developer card is) */
  expect.push({ path: "/odds", what: "Odds: 0–100 % axis", must: [">100%</span>"], mustNot: [] });
  /* Weekly: the last closed Monday–Sunday week (UTC) before the day the newest capture window ends (as the Weekly page) */
  {
    const recentEnd = recentKeys(measured).end;
    const lastDay = recentEnd !== null ? new Date(recentEnd).toISOString().slice(0, 10) : undefined;
    if (lastDay) {
      const end = lastMonday(Date.parse(`${lastDay}T00:00:00Z`));
      const week = lotterySet(end - 7 * 86_400, end);
      const s = share(week.map((i) => ({ hit: i.m >= 10, w: i.w })));
      add("weekly lottery: measured", cache.get("weekly:strict")?.current?.lottery?.measured, week.length, "");
      add("weekly lottery 10×: tokens that got there", cache.get("weekly:strict")?.current?.lottery?.reached?.[1]?.k, s.k, "");
      /* the X thread's odds post (8 December 2026): 2× first, 10× after it, under the same point-estimate rule */
      const s2 = share(week.map((i) => ({ hit: i.m >= 2, w: i.w })));
      add("weekly lottery 2×: tokens that got there", cache.get("weekly:strict")?.current?.lottery?.reached?.[0]?.k, s2.k, "");
      if (week.length) {
        const doubled = "doubled from their price at minutes 5–15, before graduation";
        if (s2.k >= MIN_POINT) expect.push({ path: "/weekly", what: "weekly 2×: point estimate", must: [`1 in ${big(100 / s2.pct)} new tokens ${doubled}`], mustNot: [] });
        else if (s2.k) expect.push({ path: "/weekly", what: `weekly 2×: ${s2.k} token(s), no point estimate`, must: [`${s2.k} of ${big(week.length)} measured new tokens ${doubled} (`], mustNot: [] });
        else expect.push({ path: "/weekly", what: "weekly 2×: none", must: [`0 of ${big(week.length)} measured new tokens ${doubled}`], mustNot: [] });
        if (s.k >= MIN_POINT) expect.push({ path: "/weekly", what: "weekly 10×: point estimate", must: [`10×: 1 in ${big(100 / s.pct)} (${big(s.k)} of ${big(week.length)})`], mustNot: [] });
        else if (s.k) expect.push({ path: "/weekly", what: `weekly 10×: ${s.k} token(s), no point estimate`, must: [`10×: ${big(s.k)} of ${big(week.length)}.`], mustNot: [] });
        else expect.push({ path: "/weekly", what: "weekly 10×: none", must: [`10×: 0 of ${big(week.length)}.`], mustNot: [] });
      }
    }
  }
  add("lottery: effective n of the weights", page?.nEff, share(items.map((i) => ({ hit: false, w: i.w }))).nEff, "n");
  /* the default page shows the same lottery (it does not depend on the definition) */
  add("lottery: default page equals strict page (10× 1 in N)", cache.get("odds:default")?.lottery?.[0]?.reached?.[1]?.oneIn ?? null, page?.reached?.[1]?.oneIn ?? null, "1in");
}

/* ---------- new-pool liquidity, written again: unknown left out, median = middle (upper of two), Odds = Launchpads ---------- */
{
  const last = new Map<string, number>();
  for (const r of liqSnaps) last.set(r.address, Number(r.reserve_usd));
  const odds = cache.get("odds:strict")?.newPoolLiquidity ?? {};
  const leagueDots: Array<{ launchpad: string; reserve: number }> = cache.get("league:strict")?.dots ?? [];
  const mid = (v: number[]) => { const x = [...v].sort((a, b) => a - b); return x.length ? x[Math.floor(x.length / 2)] : null; };
  const fmtL = (v: number) => "$" + (v < 1 ? v.toFixed(2) : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : v.toFixed(0));
  for (const lp of [...new Set(liqGrads.map((g) => g.launchpad))].sort()) {
    const vals = liqGrads.filter((g) => g.launchpad === lp).map((g) => last.get(g.address) ?? (g.reserve_usd === null ? null : Number(g.reserve_usd)));
    const known = vals.filter((v): v is number => v !== null);
    add(`new-pool liquidity ${lp}: median, Odds`, odds[lp]?.median ?? null, mid(known), "n");
    add(`new-pool liquidity ${lp}: median, Launchpads`, mid(leagueDots.filter((d) => d.launchpad === lp).map((d) => d.reserve)), mid(known), "n");
    add(`new-pool liquidity ${lp}: known / unknown`, odds[lp] ? odds[lp].known * 1000 + odds[lp].unknown : null, known.length * 1000 + (vals.length - known.length), "");
    if (lp === "bags-fm" && known.length >= 30) bothDefs("bags-liquidity", { highlight: fmtL(mid(known)!), text: "is the median liquidity of a Bags graduate's new pool" });
    if (!["meteora-dbc", "bags-fm"].includes(lp) && known.length) expect.push({ path: "/odds", what: `ladder: no "nearly empty" on ${lp}`, must: [], mustNot: [`New pools are nearly empty (median liquidity ${fmtL(mid(known)!)}`] });
    if (lp === "meteora-dbc" && known.length) expect.push({ path: "/odds", what: "Q&A: DBC median liquidity", must: [`(median liquidity ${fmtL(mid(known)!)}, n=${big(known.length)} with a known liquidity)`], mustNot: ["median liquidity 1)", "median liquidity 0)"] });
  }
}

/* ---------- Launchpads, written again (7 December 2026) ----------
 * The graduation second: last close before the graduation minute against the first close after it (traded minutes),
 * per launchpad; a median and "at least 2×" only from 30 graduates. Column heads without footnote marks. The chart opens
 * on the launchpad (not pump.fun, not PumpSwap) whose curve from 1 h (points with 5 alive) differs most from all launches. */
{
  const lp = cache.get("launchpads")?.graduationSecond;
  const mid = (v: number[]) => { const x = [...v].sort((a, b) => a - b); return x.length ? x[Math.floor(x.length / 2)] : null; };
  const per = new Map<string, number[]>();
  for (const p of measured.filter((x) => x.launchpad !== "pumpswap")) {
    const raw = gradAtAll.get(p.address);
    const t0 = Date.parse(p.created_at) / 1000;
    if (raw === undefined || raw < t0 || !priced.get(p.address)?.length) continue;
    const g = Math.floor(raw / 60) * 60;
    const c = priced.get(p.address)!.filter(([, v]) => v > 0);
    const before = c.filter(([t]) => t < g).at(-1), after = c.find(([t]) => t > g);
    if (!before || !after || !(before[2] > 0)) continue;
    per.set(p.launchpad, [...(per.get(p.launchpad) ?? []), after[2] / before[2]]);
  }
  for (const [launchpad, ratios] of per) {
    const row = lp?.byLaunchpad?.find((x: { launchpad: string }) => x.launchpad === launchpad);
    add(`graduation second ${launchpad}: graduates`, row?.n, ratios.length, "");
    add(`graduation second ${launchpad}: median change (%)`, row?.medianChangePct ?? null, ratios.length ? (mid(ratios)! - 1) * 100 : null, "%");
    add(`graduation second ${launchpad}: at least 2×`, row?.doubled, ratios.filter((r) => r >= 2).length, "");
  }
  const pf = per.get("pump-fun") ?? [];
  /* pump.fun measured once (lib/measured/graduation-measured.json), written again here: completed curves only */
  const meas = JSON.parse(readFileSync(resolve("lib", "measured", "graduation-measured.json"), "utf8")) as { measuredAt: string; rows: Array<{ completed?: boolean; lastMinute?: number; transition?: number | null }> };
  const done = meas.rows.filter((r) => r.completed === true && typeof r.lastMinute === "number");
  const lmv = done.map((r) => r.lastMinute!), trv = done.flatMap((r) => (typeof r.transition === "number" ? [r.transition] : []));
  const sg = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v) >= 9.95 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}%`;
  const dbl = lmv.filter((v) => v >= 2).length, near = trv.filter((v) => Math.abs(v - 1) <= 0.1).length;
  expect.push({ path: "/launchpads", what: `graduation second: pump.fun measured (${done.length} completed)`, must: done.length >= 30
    ? [`On pump.fun the price ${dbl / done.length >= 1 / 3 ? "often" : dbl / done.length >= 0.1 ? "sometimes" : "rarely"} doubles in the last minute of the curve as buyers complete it (${dbl} of ${done.length})${(mid(lmv)! - 1) * 100 < 50 ? `, but the typical rise in that minute is modest (median ${sg((mid(lmv)! - 1) * 100)})` : `; median ${sg((mid(lmv)! - 1) * 100)}`}`, `(${near} of ${trv.length} within ten percent; median ${sg((mid(trv)! - 1) * 100)})`, `measured ${meas.measuredAt.slice(0, 10)}`]
    : [`Too few completed pump.fun graduates measured yet (${done.length}, a claim needs 30)`], mustNot: ["as bots complete it; the move to PumpSwap itself is small"] });
  /* Launchpads look (12 December 2026): the two graduation cards open with a question; one sentence under the tiles;
   * the theater table only for the launchpads graduationFacts computes, under its own heading (no rows of "–"); the
   * example chart is marked as one */
  if (done.length >= 30) expect.push({ path: "/launchpads", what: "graduation second: one sentence under the tiles", must: [`doubles in the curve&#x27;s last minute (${dbl} of ${done.length}), and the first PumpSwap price is ${near / trv.length >= 0.5 ? "usually" : "often not"} close`], mustNot: [] });
  expect.push({ path: "/launchpads", what: "graduation cards: questions, subtitle, example marked", must: ["How much can you actually trade there?", "What happens to the price in the minute a token graduates, and is the new pool at the same price?", "Same question, other launchpads", "Where graduation is near-instant", "Not the same count as the Graduation theater above"], mustNot: ["On the chart"] });
  if (lp?.example) expect.push({ path: "/launchpads", what: "graduation second: example labelled", must: ["lp-example-kicker", ">graduation</span>", "Example: "], mustNot: [] });
  /* PumpSwap sample not shown (7 December 2026): no PumpSwap row, line, chip or cohort; the new question on each page */
  for (const path of ["/survival", "/odds", "/launchpads"]) expect.push({ path, what: "no PumpSwap row or cohort; question why", must: ["Why is PumpSwap not shown as its own row?"], mustNot: ["<b>PumpSwap</b>", "PumpSwap (graduated pump.fun)", "PumpSwap (after graduation)", "after graduation, not ranked", "after graduation, not in All", "Why is PumpSwap at the bottom", "Why is PumpSwap a separate row?", "likelier than fresh pump.fun", "compared with PumpSwap pools", "PumpSwap curve", "PumpSwap pools are graduated pump.fun tokens", "PumpSwap holds graduated pump.fun tokens"] });
  expect.push({ path: "/", what: "Overview: no PumpSwap cohort", must: ["Graduated, older and established tokens get their own view."], mustNot: ["For a graduated pump.fun token we have no reliable cohort yet.", "compared with PumpSwap pools", "likelier than fresh pump.fun"] });
  expect.push({ path: "/method", what: "Method: PumpSwap not shown as a group", must: ["not shown as a group"], mustNot: ["the PumpSwap curve is conditional", "shown only after graduation"] });
  expect.push({ path: "/launchpads", what: "league heads: no footnote marks; new question", must: ["Median life", "Launches / day", "What happens in the last minute before graduation?", "The graduation second"], mustNot: ["Median lifetime*", "read ≥ 24 h†", "all sampled‡"] });
  /* default chart */
  const surv = cache.get("survival:strict");
  if (surv) {
    let best: { lp: string; gap: number } | null = null;
    for (const c of surv.curves as Array<{ launchpad: string; points: Array<{ hours: number; survival: number; atRisk: number }> }>) {
      if (c.launchpad === "pump-fun" || c.launchpad === "pumpswap") continue;
      const sh = c.points.filter((p) => p.hours >= 1 && p.atRisk >= 5).map((p) => ({ p, a: surv.all.points.find((q: { hours: number }) => q.hours === p.hours) })).filter((x) => x.a);
      if (sh.length < 2) continue;
      const gap = sh.reduce((s, x) => s + Math.abs(x.p.survival - x.a.survival), 0) / sh.length;
      if (!best || gap > best.gap) best = { lp: c.launchpad, gap };
    }
    const names: Record<string, string> = { "meteora-dbc": "Meteora DBC", "bags-fm": "Bags", "raydium-launchlab": "Raydium LaunchLab", "letsbonk-fun": "LetsBonk", moonit: "Moonit" };
    if (best) expect.push({ path: "/launchpads", what: `league chart opens on ${best.lp}`, must: [`<b>${names[best.lp] ?? best.lp}<!-- --> vs all launches (weighted)</b>`], mustNot: [] });
  }
}

/* ---------- chasing the pump, written again (7 December 2026) ----------
 * ratio = entry (volume-weighted close of minutes 5–15) ÷ open of the first traded minute with a price, if that minute is
 * in minute 0–1; graduation minute from graduations.migrated_created_at; graduated before minute 15: left out; outcome =
 * peak (lottery rule) only before the graduation minute ≥ 2× entry; "at graduation or after" = the full peak ≥ 2× while
 * the curve peak is not. Bands under 1×, 1–2×, 2–5×, over 5×; the card compares 2–5× with under 1×. */
{
  const first = new Map(firstOpenRows.map((r) => [r.address, { t: Number(r.t), open: Number(r.open) }]));
  const gradAt = new Map(gradRows.map((r) => [r.address, Date.parse(r.migrated_created_at!) / 1000]));
  const peakOf = (c: Array<[number, number, number]>, from: number, until: number) => { const later = c.filter(([t]) => t >= from && t < until); let pk = 0; for (let i = 0; i + 1 < later.length; i++) if (later[i][1] >= 50) pk = Math.max(pk, Math.min(later[i][2], later[i + 1][2])); return pk; };
  const BANDS: Array<[string, number, number]> = [["Under 1×", 0, 1], ["1–2×", 1, 2], ["2–5×", 2, 5], ["Over 5×", 5, Infinity]];
  const odds = cache.get("odds:strict");
  for (const [label, key, keep, weighted] of [["pump.fun", "chasing", (lp: string) => lp === "pump-fun", false], ["all launches", "chasingLaunches", (lp: string) => lp !== "pumpswap", true]] as const) {
    const rows: Array<{ ratio: number; curve2: boolean; after2: boolean; any2: boolean; w: number }> = [];
    for (const p of measured.filter((x) => keep(x.launchpad))) {
      const c = priced.get(p.address);
      if (!c?.length) continue;
      const t0 = Date.parse(p.created_at) / 1000;
      let vol = 0, value = 0;
      for (const [t, v, close] of c) if (t >= t0 + 300 && t < t0 + 900 && v > 0) { vol += v; value += v * close; }
      if (!vol) continue;
      const entry = value / vol;
      const g = gradAt.get(p.address);
      const gMin = g !== undefined && g >= t0 ? Math.floor(g / 60) * 60 : null;
      if (gMin !== null && gMin < t0 + 900) continue;
      const curveX = peakOf(c, t0 + 900, gMin ?? Infinity) / entry, allX = peakOf(c, t0 + 900, Infinity) / entry;
      const after2 = gMin !== null && allX >= 2 && curveX < 2;
      const f = first.get(p.address);
      const s0 = Math.floor(t0 / 60) * 60;
      if (!f || f.t < s0 || f.t >= s0 + 120 || !(f.open > 0)) continue;
      rows.push({ ratio: entry / f.open, curve2: curveX >= 2, after2, any2: allX >= 2, w: weighted ? weight(p) : 1 });
    }
    const page = odds?.[key];
    add(`chasing ${label}: tokens measured`, page?.measured, rows.length, "");
    const mine = BANDS.map(([b, lo, hi]) => { const g = rows.filter((r) => r.ratio >= lo && r.ratio < hi); const sh = share(g.map((r) => ({ hit: r.curve2, w: r.w }))); return { b, n: g.length, k: sh.k, pct: g.length ? sh.pct : 0, kAfter: g.filter((r) => r.after2).length }; });
    for (const m of mine) {
      const pb = page?.bands?.find((x: { label: string }) => x.label === m.b);
      add(`chasing ${label}: ${m.b} (n)`, pb?.n, m.n, "");
      add(`chasing ${label}: ${m.b} doubled on the curve (%)`, m.n ? pb?.pct : null, m.n ? m.pct : null, "%");
      add(`chasing ${label}: ${m.b} doubled at graduation or after (k)`, pb?.kAfter, m.kAfter, "");
    }
    /* wording (rule of 7 December 2026): a ratio only with 30 tokens a band and 5 doubles in both */
    const up = mine[2], down = mine[0];
    const hi = up.pct >= down.pct ? up : down, lo = hi === up ? down : up;
    const ok = up.n >= 30 && down.n >= 30;
    const gap = ok && hi.k >= 5 && lo.k >= 5 && lo.pct > 0 && hi.pct > lo.pct ? hi.pct / lo.pct : null;
    /* insight: 2–5× against under 1× on pump.fun, both bands 30 tokens and 5 doubles */
    if (label === "pump.fun" && ok && up.k >= 5 && down.k >= 5) bothDefs("chasing", { highlight: insPc(up.pct), text: `of pump.fun tokens already up 2–5× when you could buy doubled again on the curve, against ${insPc(down.pct)} below their first price` });
    const gapOf = (x: number) => `${x >= 9.95 ? x.toFixed(0) : x.toFixed(1)}×`;
    const pcOf = (v: number) => (v === 0 ? "0%" : v < 0.995 ? `${v.toFixed(2)}%` : v < 9.95 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);
    const ratio = gap !== null && lo.k >= 10 ? ` (about ${gap >= 1.95 ? Math.round(gap) : gap.toFixed(1)}× as often)` : "";
    void gapOf;
    /* shares in plain counts, as the page (per100 in components/OddsTabs.tsx) */
    const sig2 = (v: number) => { const m = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1); return Math.round(v / m) * m; };
    const loc = (v: number) => Math.round(v).toLocaleString("en-US");
    const per100 = (k: number, n: number, pct: number) => (!n ? "–" : k === 0 ? `none of ${loc(n)}` : k < 5 ? `${loc(k)} of ${loc(n)}` : pct >= 9.5 ? `${Math.round(pct)} in 100` : pct >= 1 ? `about ${Math.round(pct)} in 100` : `about 1 in ${loc(sig2(100 / pct))}`);
    /* 13 December 2026 (Matej): bars again; one answer under the question, the better group first */
    const WHO = (b: typeof up) => (b === up ? "already pumping" : "already falling");
    const shares = `${per100(hi.k, hi.n, hi.pct)} versus ${per100(lo.k, lo.n, lo.pct)}`;
    const answer = !ok ? "Too few tokens yet to compare the two groups" : hi.k < 5 ? "No clear difference yet: the better group needs 5 tokens that doubled again."
      : ratio ? `Buying a token that was ${WHO(hi)} was ${ratio.replace(/^ \(| as often\)$/g, "")} more likely to double than buying one that was ${WHO(lo)}: ${shares}.`
      : `Tokens ${WHO(hi)} doubled more often than tokens ${WHO(lo)} (${shares}), but the other group has too few that doubled for a reliable ratio.`;
    if (label === "pump.fun") expect.push({ path: "/odds", what: `chasing ${label}: answer sentence${ratio ? " with ratio" : ""}`, must: [answer], mustNot: ["doubled again.</p>", "as often.</p>"] });
  }
}

/* the traits on the card (7 December 2026: top-10 holder share replaced by socials, explained in the Q&A) */
const TRAIT_IDS = ["gt", "dev", "early", "socials"];
/* the Ever alive / Alive 24 h switch applies to these; Early trading (alive a day later) and Socials (ever alive) are fixed */
const SWITCHED = ["gt", "dev"];
/* early trading, written again: traded minutes among the first 15 candles from launch (launch minute first) */
const tradedIn15 = (address: string, created: number) => { const first = Math.floor(created / 60); return new Set((candles.get(address) ?? []).filter(([t, v]) => v > 0 && Math.floor(t / 60) >= first && Math.floor(t / 60) < first + 15).map(([t]) => Math.floor(t / 60))).size; };
const EARLY: Array<[string, number, number]> = [["0–2 min", 0, 2], ["3–9 min", 3, 9], ["10–15 min", 10, 15]];
expect.push({ path: "/odds", what: "traits: top-10 left the card, Q&A explains why", must: ["t top-10 holder share shown?", "bonding curve"], mustNot: ["Top-10 holder share</b>"] });
const sitesOf = (json: string) => { try { const v = JSON.parse(json); return Array.isArray(v) ? v.length : 0; } catch { return 0; } };
/* ---------- launch traits, written again ----------
 * daily capture only, Token Info read (status 200), at least 24 h old when read; outcome: ever alive by the definition.
 * pump.fun unweighted; all launches (no PumpSwap) weighted by launches. */
{
  const bands: Array<[string, string, (p: (typeof pools)[number]) => boolean]> = [
    ["dev", "0%", (p) => Number(p.has_developer) === 1 && p.dev_holding_pct !== null && Number(p.dev_holding_pct) === 0],
    ["dev", "0–5%", (p) => p.dev_holding_pct !== null && Number(p.dev_holding_pct) > 0 && Number(p.dev_holding_pct) <= 5],
    ["dev", "Over 5%", (p) => p.dev_holding_pct !== null && Number(p.dev_holding_pct) > 5],
    ["gt", "Under 40", (p) => p.gt_score !== null && Number(p.gt_score) < 40],
    ["gt", "40–70", (p) => p.gt_score !== null && Number(p.gt_score) >= 40 && Number(p.gt_score) < 70],
    ["gt", "70 or higher", (p) => p.gt_score !== null && Number(p.gt_score) >= 70],
    /* socials at launch (stored from 7 December 2026; NULL websites = read before that): a website or an X handle, or
     * none of website, X, Telegram, Discord; Telegram/Discord only is in neither band */
    ["socials", "Has X or website", (p) => p.websites !== null && (sitesOf(p.websites) > 0 || !!p.twitter_handle)],
    ["socials", "No socials", (p) => p.websites !== null && sitesOf(p.websites) === 0 && !p.twitter_handle && !p.telegram_handle && !p.discord_url],
  ];
  for (const def of ["strict", "default"] as Def[]) {
    const odds = cache.get(`odds:${def}`);
    for (const [label, key, filter, weighted] of [["pump.fun", "traits", (lp: string) => lp === "pump-fun", false], ["all launches", "traitsLaunches", (lp: string) => lp !== "pumpswap", true]] as const) {
      const base = measured.filter((p) => filter(p.launchpad) && p.capture_kind !== "backfill" && p.age_hours_at_capture !== null && Number(p.age_hours_at_capture) <= 24 && Number(p.info_status) === 200 && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 86_400_000);
      const lives = new Map(base.map((p) => [p.address, life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def)]));
      const ever = new Map(base.map((p) => [p.address, lives.get(p.address)!.ever]));
      /* alive at 24 h (6 December 2026): every token here was read at least 24 h after launch */
      const at24 = new Map(base.map((p) => [p.address, aliveAt(lives.get(p.address)!, 24)]));
      const shareOf = (g: typeof base) => share(g.map((p) => ({ hit: !!ever.get(p.address), w: weighted ? weight(p) : 1 })));
      const shareOf24 = (g: typeof base) => share(g.map((p) => ({ hit: !!at24.get(p.address), w: weighted ? weight(p) : 1 })));
      const page = odds?.[key];
      /* early trading: its own base (daily, read >= 25 h after launch); hit = a real trade at 25 h or later */
      const earlyBase = measured.filter((p) => filter(p.launchpad) && p.capture_kind !== "backfill" && p.age_hours_at_capture !== null && Number(p.age_hours_at_capture) <= 24 && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 25 * 3_600_000);
      const dayHit = new Map(earlyBase.map((p) => { const c = Date.parse(p.created_at) / 1000; return [p.address, life(p.address, c, Date.parse(p.observed_at!) / 1000, def).last >= c + 25 * 3_600]; }));
      const earlyBands = EARLY.map(([b, lo, hi]) => { const g = earlyBase.filter((p) => { const m = tradedIn15(p.address, Date.parse(p.created_at) / 1000); return m >= lo && m <= hi; }); const sh = share(g.map((p) => ({ hit: !!dayHit.get(p.address), w: weighted ? weight(p) : 1 }))); return { b, n: g.length, k: sh.k, pct: g.length ? sh.pct : 0 }; });
      const pageEarly = page?.traits?.find((t: { id: string }) => t.id === "early");
      add(`${def}: traits ${label}, early: average alive a day later (%)`, pageEarly?.overall?.pct, share(earlyBase.map((p) => ({ hit: !!dayHit.get(p.address), w: weighted ? weight(p) : 1 }))).pct, "%");
      add(`${def}: traits ${label}, early: n (read >= 25 h)`, pageEarly?.eligible, earlyBase.length, "");
      for (const e of earlyBands) {
        const b = pageEarly?.bands?.find((x: { label: string }) => x.label === e.b);
        add(`${def}: traits ${label}, early ${e.b} alive a day later (%)`, e.n ? b?.pct : null, e.n ? e.pct : null, "%");
        add(`${def}: traits ${label}, early ${e.b} (n)`, b?.n, e.n, "");
      }
      add(`${def}: traits ${label}, average ever alive (%)`, page?.overall?.pct, shareOf(base).pct, "%");
      add(`${def}: traits ${label}, n`, page?.eligible, base.length, "");
      add(`${def}: traits ${label}, average alive at 24 h (%)`, page?.overall?.pct24, shareOf24(base).pct, "%");
      /* wording on /odds (strict): a trait where one band holds >= 90 % of the tokens with it read and the others fewer
       * than 30 together is one sentence; GT Score: the two bands with tokens, as counts; never a "× gap" ratio */
      if (def === "strict") {
        const phrase: Record<string, string> = { "0–2 min": "trades in 0–2 of their first 15 minutes", "3–9 min": "trades in 3–9 of their first 15 minutes", "10–15 min": "trades in 10–15 of their first 15 minutes", "Has X or website": "an X account or a website", "No socials": "no website, X, Telegram or Discord", "0%": "a developer wallet holding 0%", "0–5%": "a developer wallet holding up to 5%", "Over 5%": "a developer wallet holding over 5%", "Under 40": "a GT Score under 40", "40–70": "a GT Score of 40–70", "70 or higher": "a GT Score of 70 or higher" };
        for (const trait of TRAIT_IDS.filter((t) => t !== "early")) {
          const counts = bands.filter(([t]) => t === trait).map(([, b, test]) => ({ b, g: base.filter(test) }));
          const known = counts.reduce((s, c) => s + c.g.length, 0);
          const top = counts.reduce((a, c) => (c.g.length > a.g.length ? c : a));
          if (!(known && top.g.length / known >= 0.9 && known - top.g.length < 30)) expect.push({ path: "/odds", what: `traits ${label} ${trait}: compared by band`, must: [], mustNot: [`token has ${phrase[top.b]}, so this trait cannot`] });
        }
        /* best vs worst band (rule of 6 December 2026, written again): a band shown only with >= 30 tokens; a "× gap"
         * only when the better of the two shown bands has >= 5 alive and the worse a share above zero; one-band traits
         * are a sentence. The page opens on "ever alive"; "Alive 24 h" is enabled only when a pump.fun trait has a
         * better band with >= 5 tokens alive at 24 h. The insight names the strongest valid gap. */
        const gapOf = (x: number) => `${x >= 9.95 ? x.toFixed(0) : x.toFixed(1)}×`;
        const pcOf = (v: number) => (v === 0 ? "0%" : v < 0.995 ? `${v.toFixed(2)}%` : v < 9.95 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);
        const compare = (trait: string, outcome: "ever" | "alive24") => {
          const all = trait === "early" ? earlyBands : bands.filter(([t]) => t === trait).map(([, b, test]) => { const g = base.filter(test); const sh = outcome === "ever" ? shareOf(g) : shareOf24(g); return { b, n: g.length, k: sh.k, pct: g.length ? sh.pct : 0 }; });
          const known = all.reduce((x, c) => x + c.n, 0), top = all.reduce((x, c) => (c.n > x.n ? c : x));
          if (known && top.n / known >= 0.9 && known - top.n < 30) return null;
          const shown = all.filter((c) => c.n >= 30).sort((x, y) => y.pct - x.pct);
          if (shown.length < 2) return { shown, gap: null as number | null, best: shown[0], worst: undefined };
          const best = shown[0], worst = shown[shown.length - 1];
          /* 7 December 2026: both bands need 5 alive for a ratio */
          return { shown, best, worst, gap: best.k >= 5 && worst.k >= 5 && worst.pct > 0 && best.pct > worst.pct ? best.pct / worst.pct : null };
        };
        const outName = { ever: "ever alive", alive24: "alive at 24 h" } as const;
        const outOf = (trait: string) => (trait === "early" ? "alive a day later" : "ever alive");
        let strongest: { trait: string; c: NonNullable<ReturnType<typeof compare>> } | null = null;
        for (const trait of TRAIT_IDS) {
          const c = compare(trait, "ever");
          if (!c) continue;
          if (c.gap === null) expect.push({ path: "/odds", what: `traits ${label} ${trait}: no ratio`, must: [], mustNot: [`${c.best && c.worst && c.worst.pct > 0 ? gapOf(c.best.pct / c.worst.pct) : "none×"} gap`] });
          if (c.gap !== null && (!strongest || c.gap > strongest.c.gap!)) strongest = { trait, c };
          for (const x of c.shown) if (x.n < 30) expect.push({ path: "/odds", what: "a band under 30 shown", must: [], mustNot: [`n=${x.n}<`] });
        }
        if (label === "pump.fun") {
          const who = "pump.fun";
          /* 12 December 2026: the traits card left the page (GT Score tab, rendered on click); the strongest gap is still computed */
          void who; void outOf; void outName; void strongest; void SWITCHED;
          /* Developer wallet share card (13 December 2026): one sentence by the order of its bands */
          const dev = bands.filter(([t]) => t === "dev").map(([, b, test]) => { const g = base.filter(test); const sh = shareOf(g); return { b, n: g.length, k: sh.k, pct: g.length ? sh.pct : 0 }; }).filter((x) => x.n >= 30);
          const DEVP: Record<string, string> = { "0%": "held nothing", "0–5%": "held up to 5%", "Over 5%": "held over 5%" };
          const p = dev.map((x) => x.pct);
          const list = dev.map((x) => `${pcOf(x.pct)} when the developer ${DEVP[x.b]}`).join(", ");
          const rising = p.every((v, i) => i === 0 || v > p[i - 1]), falling = p.every((v, i) => i === 0 || v < p[i - 1]);
          /* 13 December 2026 (Matej): a short answer first, then the shares from the highest to the lowest */
          const sorted = [...dev].sort((a, b) => b.pct - a.pct);
          const ranked = sorted.map((x, i) => (i === 0 ? `Tokens whose developer ${DEVP[x.b]} ever had a real market ${pcOf(x.pct)} of the time`
            : `${i === sorted.length - 1 && sorted.length > 2 ? "and " : ""}those whose developer ${DEVP[x.b]}, ${i === sorted.length - 1 && x.pct < sorted[0].pct ? "only " : ""}${pcOf(x.pct)}`)).join("; ");
          const devText = dev.length < 2 ? "Not yet: too few tokens to compare developer shares"
            : Math.max(...dev.map((x) => x.k)) < 5 ? "Not yet: no group has 5 tokens"
            : (rising || falling) && Math.min(...dev.map((x) => x.k)) >= 5 ? `Yes: the more the developer held at launch, the ${rising ? "more" : "less"} often pump.fun tokens ever had a real market (${list}).`
            : `${rising || falling ? "Not clearly yet" : "Not clearly"}. ${ranked}.`;
          expect.push({ path: "/odds", def: "strict", what: "developer wallet share: sentence", must: [devText], mustNot: [] });
        }
      }
      /* insight candidates on pump.fun (TRAIT_RULE written again): bands of 30, sorted by share; GT Score needs 5 alive in
       * both bands; early trading 5 in the better one (the worse one as a count when under 5) */
      if (label === "pump.fun") {
        const two = <T extends { n: number; pct: number }>(all: T[]) => { const shown = all.filter((c) => c.n >= 30).sort((x, y) => y.pct - x.pct); return shown.length >= 2 ? { best: shown[0], worst: shown[shown.length - 1] } : null; };
        const gt = two(bands.filter(([t]) => t === "gt").map(([, b, test]) => { const g = base.filter(test); const sh = shareOf(g); return { b, n: g.length, k: sh.k, pct: g.length ? sh.pct : 0 }; }));
        const say = (b: string) => (b === "Under 40" ? "under 40" : `of ${b}`);
        if (gt && gt.best.k >= 5 && gt.worst.k >= 5 && gt.worst.pct > 0 && gt.best.pct > gt.worst.pct) ins.set(`${def}|gt-score`, { highlight: insPc(gt.best.pct), text: `of pump.fun tokens with a GT Score ${say(gt.best.b)} were ever alive, against ${insPc(gt.worst.pct)} ${say(gt.worst.b)}` });
        const ea = two(earlyBands), mins = (b: string) => b.replace(" min", "");
        if (ea && ea.best.k >= 5 && ea.best.pct > ea.worst.pct) ins.set(`${def}|early-trading`, { highlight: insPc(ea.best.pct), text: `of pump.fun tokens trading in ${mins(ea.best.b)} of their first 15 minutes were alive a day later, against ${ea.worst.k >= 5 && ea.worst.pct > 0 ? `${insPc(ea.worst.pct)} with ${mins(ea.worst.b)}` : `${insBig(ea.worst.k)} of ${insBig(ea.worst.n)} with ${mins(ea.worst.b)}`}` });
      }
      for (const [trait, band, test] of bands) {
        const g = base.filter(test);
        const b = page?.traits?.find((t: { id: string }) => t.id === trait)?.bands?.find((x: { label: string }) => x.label === band);
        add(`${def}: traits ${label}, ${trait} ${band} (%)`, g.length ? b?.pct : null, g.length ? shareOf(g).pct : null, "%");
        add(`${def}: traits ${label}, ${trait} ${band} (n)`, b?.n, g.length, "");
        add(`${def}: traits ${label}, ${trait} ${band} alive 24 h (%)`, g.length ? b?.pct24 : null, g.length ? shareOf24(g).pct : null, "%");
      }
    }
  }
}

/* ---------- best launchpad, written again (rule of 4 December 2026) ----------
 * The highest share among launchpads with >= 5 tokens behind it is named "best" only if it also has >= 20 tokens whose
 * state at that hour is known (died earlier, or observed at least that long) and no capture window carrying more than
 * half of the alive tokens' weight; a launchpad that fails is not passed over for a lower one. Also: no launchpad's
 * curve at 1 h may lie above its ever-alive share. */
const RULE = { alive: 5, known: 20, window: 0.5 };
const passes = (b: { alive: number; known: number; top: number | null }) => b.alive >= RULE.alive && b.known >= RULE.known && (b.top === null || b.top <= RULE.window);
const backed = (items: Array<{ alive: boolean; known: boolean; w: number; window: string }>, oneWindow = false) => {
  const a = items.filter((i) => i.alive && i.known);
  const sum = a.reduce((s, i) => s + i.w, 0);
  const by = new Map<string, number>();
  for (const i of a) by.set(i.window, (by.get(i.window) ?? 0) + i.w);
  return { alive: a.length, known: items.filter((i) => i.known).length, top: oneWindow ? null : sum ? Math.max(...by.values()) / sum : 0 };
};
/* the top contender (>= MIN_ALIVE behind it), named only if it passes the whole rule and at least 2 launchpads pass it
 * (5 December 2026: one passing launchpad is "best" only by sample size); few = the top one passes, but it is alone */
const top = <T extends { b: { alive: number } }>(list: T[], share: (x: T) => number) => {
  const passing = list.filter((x) => passes(x.b as never)).length;
  const c = list.filter((x) => x.b.alive >= MIN_ALIVE);
  if (!c.length) return { named: null, contenders: 0, few: false, passing };
  const best = c.reduce((a, x) => (share(x) > share(a) ? x : a));
  const ok = passes(best.b as never);
  return { named: ok && passing >= 2 ? best : null, contenders: c.length, few: ok && passing < 2, passing };
};
const FEW = "too few launchpads with enough tokens to compare yet";
/* the curves' grid: every hour to 7 days (14 December 2026) */
const HOURS = Array.from({ length: 169 }, (_, h) => h);
const above: string[] = [];
for (const def of ["strict", "default"] as Def[]) {
  const s = cache.get(`survival:${def}`);
  const lg = cache.get(`league:${def}`);
  const d3: Array<{ lp: string; s72: number; b: ReturnType<typeof backed> }> = [];
  const d24: Array<{ lp: string; s24: number; b: ReturnType<typeof backed> }> = [];
  const ever: Array<{ lp: string; pct: number; n: number; b: ReturnType<typeof backed> }> = [];
  for (const lp of [...new Set(measured.map((p) => p.launchpad))].filter((x) => x !== "pumpswap").sort()) {
    const items = measured.filter((p) => p.launchpad === lp).map((p) => ({ p, w: weight(p), l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
    const curve = s?.curves.find((c: { launchpad: string }) => c.launchpad === lp);
    const pt = (h: number) => curve?.points.find((x: { hours: number }) => x.hours === h);
    const sw = items.reduce((a, x) => a + x.w, 0);
    const everPct = (items.filter((x) => x.l.ever).reduce((a, x) => a + x.w, 0) / sw) * 100;
    const s1 = km(items, 1) * 100;
    const row = lg?.rows.find((r: { launchpad: string }) => r.launchpad === lp);
    add(`${def}: ${lp} ever alive (%, League)`, row?.everAlivePct, everPct, "%");
    add(`${def}: ${lp} sampled (League; daily capture only)`, row?.sampled, items.length, "");
    add(`${def}: ${lp} alive at 1 h (%, curve)`, pt(1) ? pt(1).survival * 100 : null, gate(aliveCount(items, 1), s1), "%");
    add(`${def}: ${lp} alive at 24 h (%, League; ${aliveCount(items, 24)} alive)`, row?.alive24h ? row.alive24h.survival * 100 : null, gate(aliveCount(items, 24), km(items, 24) * 100), "%");
    const lpEver = items.filter((x) => x.l.ever), m0 = kmMedian(lpEver);
    add(`${def}: ${lp} median lifetime (h, League)`, row?.medianAliveHours, m0 !== null && aliveCount(lpEver, m0) >= MIN_ALIVE ? m0 : null, "h");
    /* every point on the curve has >= MIN_ALIVE tokens alive, and the curve runs to the last hour that has */
    for (const h of HOURS) {
      const n = aliveCount(items, h), shown = !!pt(h);
      if (shown && n < MIN_ALIVE) rule.push(`${def} ${lp} curve: point at ${h} h shown with ${n} alive`);
      if (!shown && n >= MIN_ALIVE && curve) rule.push(`${def} ${lp} curve: point at ${h} h missing though ${n} alive`);
    }
    if (pt(1) && s1 > everPct + 1e-9) above.push(`${def} ${lp} independent: 1 h ${s1.toFixed(2)}% > ever ${everPct.toFixed(2)}%`);
    if (curve && pt(1) && pt(1).survival * 100 > curve.everAlivePct + 1e-9) above.push(`${def} ${lp} page: 1 h ${(pt(1).survival * 100).toFixed(2)}% > ever ${curve.everAlivePct.toFixed(2)}%`);
    if (lp === "pumpswap") continue;
    const b72 = backed(items.map((x) => ({ alive: aliveAt(x.l, 72), known: knownAt(x.l, 72), w: x.w, window: windowOf(x.p) })));
    /* the 3 d point exists only with >= MIN_ALIVE tokens alive (empty on both sides otherwise) */
    add(`${def}: ${lp} 3 d, tokens alive`, pt(72)?.backing?.alive, gate(b72.alive, b72.alive), "");
    add(`${def}: ${lp} 3 d, tokens observed`, pt(72)?.backing?.known, gate(b72.alive, b72.known), "");
    add(`${def}: ${lp} 3 d, largest window's weight (%)`, pt(72)?.backing ? pt(72).backing.topWindowShare * 100 : null, gate(b72.alive, b72.top! * 100), "%");
    d3.push({ lp, s72: km(items, 72), b: b72 });
    d24.push({ lp, s24: km(items, 24), b: backed(items.map((x) => ({ alive: aliveAt(x.l, 24), known: knownAt(x.l, 24), w: x.w, window: windowOf(x.p) }))) });
    ever.push({ lp, pct: everPct, n: items.length, b: backed(items.map((x) => ({ alive: x.l.ever, known: true, w: x.w, window: windowOf(x.p) }))) });
  }
  /* insight: launchpad of the day (Highlights), both definitions: today's windows, observed >= 1 h, alive past 1 h */
  {
    const rk = recentKeys(measured).keys;
    const coh = measured.filter((p) => p.launchpad !== "pumpswap" && rk.has(windowOf(p)) && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 3_600_000);
    const list = [...new Set(coh.map((p) => p.launchpad))].map((lp) => { const g = coh.filter((p) => p.launchpad === lp); const k = g.filter((p) => life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).hours > 1).length; return { lp, k, n: g.length, b: { alive: k, known: g.length, top: null } }; });
    const named = top(list, (x) => x.k / x.n).named;
    if (named) ins.set(`${def}|launchpad-of-day`, { highlight: `${((named.k / named.n) * 100).toFixed(1)}%`, text: `of ${launchpadName(named.lp)} tokens in today's sample were still alive at 1 h, the best of any launchpad` });
  }
  if (def !== "strict") continue;
  /* the sentences the strict pages must say */
  const n3 = top(d3, (x) => x.s72);
  if (n3.named) expect.push({ path: "/survival", what: `best at 3 d: ${n3.named.lp}`, must: ["after 3 days the best launchpad", `${n3.named.b.alive} tokens alive of ${n3.named.b.known} observed)`], mustNot: [] });
  else if (n3.few) expect.push({ path: "/survival", what: "best at 3 d: one launchpad passes, none named", must: [`after 3 days, ${FEW}`], mustNot: ["after 3 days the best launchpad"] });
  else if (!n3.contenders) expect.push({ path: "/survival", what: "best at 3 d: no launchpad with 5 alive", must: [`no launchpad has ${MIN_ALIVE} sampled tokens still alive at 3 days yet`], mustNot: ["after 3 days the best launchpad"] });
  else expect.push({ path: "/survival", what: "best at 3 d: too few to name", must: ["after 3 days too few tokens are still observed to name a best launchpad"], mustNot: ["after 3 days the best launchpad"] });
  /* Launchpads' League headline (14 December 2026): alive at 24 h, as Overview; "ever had a real market" only while no
   * launchpad has a 24 h point (MIN_ALIVE alive) */
  const n24 = top(d24, (x) => x.s24);
  const ne = top(ever, (x) => x.pct);
  if (n24.contenders) {
    if (n24.named) expect.push({ path: "/launchpads", what: `most alive at 24 h: ${n24.named.lp}`, must: [`${launchpadName(n24.named.lp)} keeps the most of its sampled tokens alive at 24 h`, `${n24.named.b.alive.toLocaleString("en-US")} alive of ${n24.named.b.known.toLocaleString("en-US")} observed)`], mustNot: ["has the most new tokens that ever had a real market"] });
    else if (n24.few) expect.push({ path: "/launchpads", what: "most alive at 24 h: one launchpad passes, none named", must: [FEW], mustNot: ["keeps the most of its sampled tokens alive at 24 h"] });
    else expect.push({ path: "/launchpads", what: "most alive at 24 h: too few to name", must: ["too few tokens alive at 24 h to name the launchpad"], mustNot: ["keeps the most of its sampled tokens alive at 24 h"] });
  } else if (ne.named) expect.push({ path: "/launchpads", what: `most ever alive: ${ne.named.lp}`, must: [`${ne.named.pct.toFixed(1)}%, ${ne.named.b.alive} of ${big(ne.named.n)})`], mustNot: [] });
  else if (ne.few) expect.push({ path: "/launchpads", what: "most ever alive: one launchpad passes, none named", must: [FEW], mustNot: ["has the most new tokens"] });
  else expect.push({ path: "/launchpads", what: "most ever alive: too few to name", must: ["too few tokens to name the launchpad"], mustNot: ["has the most new tokens"] });
  /* Highlights: latest sample (daily or catch-up window), new launches observed >= 1 h, alive past 1 h; one window by design */
  const recentHl = recentKeys(measured).keys;
  const cohort = measured.filter((p) => p.launchpad !== "pumpswap" && recentHl.has(windowOf(p)) && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 3_600_000);
  const hl = [...new Set(cohort.map((p) => p.launchpad))].map((lp) => {
    const g = cohort.filter((p) => p.launchpad === lp);
    const k = g.filter((p) => life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).hours > 1).length;
    return { lp, k, n: g.length, b: { alive: k, known: g.length, top: null } };
  });
  const hlR = top(hl, (x) => x.k / x.n), hlTop = hlR.named;
  {
    const floor = RULES[def].t;
    const deaths = cohort.map((p) => life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def)).filter((l) => l.ever && !l.alive);
    expect.push({ path: "/highlights", what: "Q&A: measurement floor", must: [`a token needs ${floor} traded minutes before it counts as alive`, `${deaths.filter((l) => l.hours * 60 < floor + 5).length} of ${deaths.length} deaths came within ${floor + 5} min`], mustNot: [] });
  }
  if (hlTop) expect.push({ path: "/highlights", what: `launchpad of the day: ${hlTop.lp}`, must: [`(${hlTop.k.toLocaleString("en-US")} of ${hlTop.n.toLocaleString("en-US")}).`, "With this sample size, the true rate is likely between"], mustNot: [] });
  else if (hlR.few) expect.push({ path: "/highlights", what: "launchpad of the day: one launchpad passes, none named", must: ["Too few launchpads with enough tokens to compare yet"], mustNot: ["Best 1 h survival"] });
  else expect.push({ path: "/highlights", what: "launchpad of the day: too few to name", must: ["Too few tokens in today's sample to name a launchpad"], mustNot: ["Best 1 h survival"] });
  /* Weekly (8 December 2026): no launchpad is named the best of the week */
  expect.push({ path: "/weekly", what: "weekly: no best launchpad", must: ["Lifespans of the week", "Launches per day", "Kill zone", "Share on X", "Post on X", "Full thread (", "weekend"], mustNot: ["Best launchpad", "best launchpad of the week", "Sample data", "Wall St vs Degens", "Copy for X", ">X thread<", "Purple: weekend", "Memecoin launches, same week", "Purple: weekend. Memecoin", "memecoin launches indexed on the", "Solana ETF funds", "SOL ETFs", "SoSoValue"] });
/* 13 December 2026 (Matej): no SOL ETF or SoSoValue on Market and Method either (the capture goes on, checked above) */
expect.push({ path: "/market", what: "Market: no SOL ETF", must: ["Stablecoins"], mustNot: ["SOL ETF", "SoSoValue", "ETF flows"] });
expect.push({ path: "/method", what: "Method: no SOL ETF or SoSoValue", must: ["CoinGecko API"], mustNot: ["SOL ETF", "SoSoValue"] });
}
/* Weekly cards: alive at 1 h (pools observed >= 1 h) and median lifetime, under the minimum-alive rule */
for (const def of ["strict", "default"] as Def[]) {
  const wk = cache.get(`weekly:${def}`)?.current;
  if (!wk) continue;
  const from = Date.parse(wk.from), to = Date.parse(wk.to);
  const items = measured.filter((p) => p.launchpad !== "pumpswap" && Date.parse(p.created_at) >= from && Date.parse(p.created_at) < to)
    .map((p) => ({ p, w: weight(p), l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
  add(`${def}: weekly sampled launches (daily capture only)`, wk.sampled, items.length, "");
  const e1 = items.filter((x) => Date.parse(x.p.observed_at!) - Date.parse(x.p.created_at) >= 3_600_000);
  const k1 = e1.filter((x) => x.l.hours > 1).length;
  add(`${def}: weekly alive at 1 h (%; "–" under ${MIN_ALIVE}: ${k1})`, wk.alive1h?.shown === false ? null : wk.alive1h?.pct ?? null, gate(k1, share(e1.map((x) => ({ hit: x.l.hours > 1, w: x.w }))).pct), "%");
  const ev = items.filter((x) => x.l.ever), m0 = kmMedian(ev);
  add(`${def}: weekly median lifetime (h)`, wk.medianLifeHours, m0 !== null && aliveCount(ev, m0) >= MIN_ALIVE ? m0 : null, "h");
  /* Lifespans of the week: the longest lifetime among the week's ever-alive tokens, the fastest observed death */
  const byAddr = (x: { p: { address: string } }, y: { p: { address: string } }) => (x.p.address < y.p.address ? -1 : 1);
  const longest = [...ev].sort((x, y) => y.l.hours - x.l.hours || byAddr(x, y))[0];
  const fastest = ev.filter((x) => !x.l.alive).sort((x, y) => x.l.hours - y.l.hours || byAddr(x, y))[0];
  add(`${def}: weekly longest lifetime (h)`, wk.lifespans?.longest?.hours ?? null, longest ? longest.l.hours : null, "h");
  add(`${def}: weekly fastest death (h)`, wk.lifespans?.fastest?.hours ?? null, fastest ? fastest.l.hours : null, "h");
  if (def === "strict" && wk.lifespans?.longest && longest?.p.address === wk.lifespans.longest.pool) expect.push({ path: "/weekly", what: "weekly longest-lived token", must: [`$${wk.lifespans.longest.symbol}`], mustNot: [] });
  /* 24h survivors → day 7 per launchpad: of all sampled tokens alive at 24 h and read at least 7 days after launch, k
   * alive at day 7 (plain counts); shown only with MIN_ALIVE alive at day 7 */
  /* the day-7 column is shown only once a launchpad fills it (8 December 2026) */
  const anyDay7 = (wk.survivors ?? []).some((sv: { day7?: { shown?: boolean; pct?: number | null } | null }) => sv.day7?.shown && sv.day7.pct != null);
  if (def === "strict") expect.push({ path: "/weekly", what: `weekly: day-7 column ${anyDay7 ? "shown" : "hidden"}`, must: anyDay7 ? ["24h survivors → day 7"] : [], mustNot: anyDay7 ? [] : ["24h survivors → day 7"] });
  for (const sv of wk.survivors ?? []) {
    /* alive at 24 h among this week's tokens of the launchpad: a share only with MIN_ALIVE, else the count ("2 alive") */
    const mine = items.filter((x) => x.p.launchpad === sv.launchpad);
    const k24 = aliveCount(mine, 24);
    add(`${def}: weekly ${sv.launchpad} alive at 24 h (k)`, sv.alive24SoFar ?? null, k24, "");
    if (def === "strict" && k24 < MIN_ALIVE) expect.push({ path: "/weekly", what: `weekly ${sv.launchpad}: ${k24} alive at 24 h, no share`, must: [`${k24} alive`], mustNot: [] });
    const all = measured.filter((p) => p.launchpad === sv.launchpad).map((p) => ({ p, l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
    const at24 = all.filter((x) => aliveAt(x.l, 24) && Date.parse(x.p.observed_at!) - Date.parse(x.p.created_at) >= 168 * 3_600_000);
    const k7 = at24.filter((x) => aliveAt(x.l, 168)).length;
    add(`${def}: weekly ${sv.launchpad} 24h survivors read 7 days later (n)`, sv.day7?.n ?? 0, at24.length, "");
    add(`${def}: weekly ${sv.launchpad} alive at day 7 of them (k)`, sv.day7?.k ?? 0, k7, "");
    if (def === "strict" && k7 >= MIN_ALIVE) expect.push({ path: "/weekly", what: `weekly ${sv.launchpad}: 24h survivors → day 7`, must: [`(${k7} of ${at24.length})`], mustNot: [] });
  }
}

/* ---------- Overview (4 December 2026), written again ----------
 * Hero card: pump.fun, horizons 1, 3, 6, 12, 24, 48, 72, 168 h with >= MIN_ALIVE alive; B = the largest, A = 24 h when
 * B >= 72 h, else 1 h; share = S(B) / S(A), n = tokens alive at A. Today's sample: the latest daily window, launches
 * observed >= 1 h, in three weighted parts (never alive, died, still alive; the last shown with >= MIN_ALIVE). Launchpads
 * card: the 24 h point per launchpad and the best-launchpad rule. Lifespans: the three longest still alive (all daily
 * pools) and the three fastest deaths of the latest daily sample. Odds and Weekly cards: the numbers checked above. */
const SYM = (p: (typeof pools)[number]) => (p.name ?? "").split(" / ")[0];
for (const def of ["strict", "default"] as Def[]) {
  const s = cache.get(`survival:${def}`);
  const lifeOf = (p: (typeof pools)[number]) => life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def);
  const itemsOf = (lp: string) => measured.filter((p) => p.launchpad === lp).map((p) => ({ p, w: weight(p), l: lifeOf(p) }));
  add(`${def}: Overview hero, tokens sampled`, s?.pools, measured.length, "");
  /* the hero's n is the Survival page's: new launches, PumpSwap out (14 December 2026) */
  if (s?.launches) expect.push({ path: "/", def, what: `hero (${def}): sample n as on Survival`, must: [`We compare it with ${s.launches.toLocaleString("en-US")} sampled new launches`], mustNot: [] });
  /* hero card: pump.fun alone, plain counts. k of n = of the tokens alive at A read at least B hours after creation
   * (time to reach B, whatever happened), those alive at B; share = k / n; Wilson interval on the same k and n */
  const span = (x: { p: (typeof pools)[number] }) => (Date.parse(x.p.observed_at!) - Date.parse(x.p.created_at)) / 3_600_000;
  const pairK = <T extends { p: (typeof pools)[number]; l: Life }>(items: T[], a: number, b: number) => { const n = items.filter((x) => aliveAt(x.l, a) && span(x) >= b); return { k: n.filter((x) => aliveAt(x.l, b)).length, n: n.length }; };
  const pfItems = itemsOf("pump-fun");
  /* 14 December 2026 (Matej): from 24 h, the longest of 7 d and 3 d whose group has 30+ tokens (n), else 24 h → 3 d;
   * before that, the last horizon with 5 alive, from 1 h */
  const heroPick = (kn: (b: number) => { k: number; n: number } | null) => { const c = [168, 72].map((b) => ({ b, x: kn(b) })).filter((y) => y.x && y.x.k >= MIN_ALIVE); return c.find((y) => y.x!.n >= 30) ?? c.find((y) => y.b === 72) ?? null; };
  const mineDay = heroPick((b) => pairK(pfItems, 24, b));
  const shownH = [1, 3, 6, 12, 24, 48, 72, 168].filter((h) => aliveCount(pfItems, h) >= MIN_ALIVE);
  const B = mineDay ? mineDay.b : shownH.at(-1) ?? null;
  const A = mineDay ? 24 : B !== null ? (B >= 72 && shownH.includes(24) ? 24 : 1) : null;
  const pf = s?.curves.find((c: { launchpad: string }) => c.launchpad === "pump-fun");
  const pageDay = heroPick((b) => { const kn = pf?.pairs?.[24]?.[b]; return kn ? { k: kn[0], n: kn[1] } : null; });
  const pageShown = [1, 3, 6, 12, 24, 48, 72, 168].filter((h) => (pf?.plain?.[h]?.[0] ?? 0) >= MIN_ALIVE);
  const pB = pageDay ? pageDay.b : pageShown.at(-1) ?? null, pA = pageDay ? 24 : pB !== null ? (pB >= 72 && pageShown.includes(24) ? 24 : 1) : null;
  add(`${def}: Overview hero, pump.fun from (h)`, pA, A, "");
  add(`${def}: Overview hero, pump.fun to (h; axis end)`, pB, B, "");
  const ok = A !== null && B !== null && B > A && pairK(pfItems, A, B).k >= MIN_ALIVE;
  const pageKN = pA !== null && pB !== null && pB > pA ? pf?.pairs?.[pA]?.[pB] ?? null : null;
  const mine = ok ? pairK(pfItems, A!, B!) : null;
  add(`${def}: Overview hero, k (alive at B)`, pageKN?.[0] ?? null, mine?.k ?? null, "");
  add(`${def}: Overview hero, n (alive at A, read >= B h after creation)`, pageKN?.[1] ?? null, mine?.n ?? null, "");
  add(`${def}: Overview hero, share = k / n (%)`, pageKN ? (pageKN[0] / pageKN[1]) * 100 : null, mine ? (mine.k / mine.n) * 100 : null, "%");
  /* both definitions: whenever the share is shown, k of n and the interval stand beside it */
  if (mine) {
    const ci = wilsonPct(mine.k / mine.n, mine.n), pctText = (v: number) => (v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`);
    expect.push({ path: "/", def, what: `hero (${def}): share, k of n and Wilson CI`, must: [pctText((mine.k / mine.n) * 100), `${mine.k.toLocaleString("en-US")} of ${mine.n.toLocaleString("en-US")}`, `the true rate is likely between ${ci.low.toFixed(0)}% and ${ci.high.toFixed(0)}%`], mustNot: ["share weighted"] });
  }
  /* the hero card's two steps (12 December 2026, Matej; the line is gone, its points mixed groups): n alive at A, k of
   * them still alive at B, the headline's one group */
  if (mine) {
    const lbl = (h: number) => (h < 48 ? `${h} h` : `${h / 24} days`);
    expect.push({ path: "/", def, what: `hero (${def}): two steps of one group`, must: [`${mine.n.toLocaleString("en-US")} pump.fun tokens alive at ${lbl(A!)}, ${mine.k.toLocaleString("en-US")} of them still alive at ${lbl(B!)}`, "ov-flow"], mustNot: ["still alive at each later hour"] });
  }
  /* today's sample */
  const launches = measured.filter((p) => p.launchpad !== "pumpswap");
  const recent = recentKeys(launches).keys;
  const today = launches.filter((p) => recent.has(windowOf(p)) && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 3_600_000).map((p) => ({ p, w: weight(p), l: lifeOf(p) }));
  const t = cache.get(`overview:${def}`)?.cohort?.today;
  const part = (test: (l: Life) => boolean) => share(today.map((x) => ({ hit: test(x.l), w: x.w })));
  const never = part((l) => !l.ever), died = part((l) => l.ever && !l.alive), still = part((l) => l.alive);
  add(`${def}: Overview today, never had a real market (%)`, t?.never.pct, never.pct, "%");
  add(`${def}: Overview today, had one and died (%)`, t?.died.pct, died.pct, "%");
  add(`${def}: Overview today, still alive (%; "–" under ${MIN_ALIVE}: ${still.k})`, t?.alive.pct, gate(still.k, still.pct), "%");
  add(`${def}: Overview today, still alive (tokens)`, t?.alive.k, still.k, "");
  add(`${def}: Overview today, n`, t?.never.n, today.length, "");
  if (def === "strict") {
    const launchesLatest = [...groups.entries()].filter(([key]) => recent.has(key.slice(0, key.lastIndexOf("|"))) && !key.endsWith("|pumpswap")).reduce((a, [, g]) => a + Math.max(g.pages * 20, g.measured), 0);
    expect.push({ path: "/", what: "Q&A: today's sample", must: [`${big(today.length)} tokens of ~${big(launchesLatest)} launches in the last `], mustNot: [] });
  }
  /* the three parts are every token once */
  if (t && t.never.k + t.died.k + t.alive.k !== t.never.n) rule.push(`${def} Overview today: ${t.never.k} + ${t.died.k} + ${t.alive.k} tokens is not n=${t.never.n}`);
  /* Launchpads card: alive at 24 h, curve point (PumpSwap left out), best only under the rule */
  const lp24: Array<{ lp: string; s24: number; b: ReturnType<typeof backed> }> = [];
  for (const lp of [...new Set(launches.map((p) => p.launchpad))].sort()) {
    const items = itemsOf(lp);
    const c = s?.curves.find((x: { launchpad: string }) => x.launchpad === lp);
    const p24 = c?.points.find((x: { hours: number }) => x.hours === 24);
    const a24 = aliveCount(items, 24);
    add(`${def}: Overview launchpads card, ${lp} alive at 24 h (%; ${a24} alive)`, p24 ? p24.survival * 100 : null, gate(a24, km(items, 24) * 100), "%");
    add(`${def}: Overview launchpads card, ${lp} "so far" at 24 h`, c?.aliveSoFar?.[24], a24, "");
    if (a24 >= MIN_ALIVE) lp24.push({ lp, s24: km(items, 24), b: backed(items.map((x) => ({ alive: aliveAt(x.l, 24), known: knownAt(x.l, 24), w: x.w, window: windowOf(x.p) }))) });
  }
  /* Launchpads card (5 December 2026): alive at 24 h once a launchpad has >= MIN_ALIVE alive at 24 h, until then "ever
   * had a real market" (weighted, k of n, as the League table); best only under the rule; both definitions */
  {
    const name = (id: string) => ({ "pump-fun": "pump.fun", "meteora-dbc": "Meteora DBC", "raydium-launchlab": "Raydium LaunchLab", "bags-fm": "Bags", "letsbonk-fun": "LetsBonk", moonit: "Moonit" } as Record<string, string>)[id] ?? id;
    const pctText = (v: number) => (v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`);
    if (lp24.length) {
      const named = top(lp24, (x) => x.s24);
      expect.push({ path: "/", def, what: `launchpads card (${def}): mode alive at 24 h`, must: ["alive at 24 h · "], mustNot: ["no launchpad has 5 tokens alive at 24 h yet"] });
      if (named.named) expect.push({ path: "/", def, what: `launchpads card (${def}): best ${named.named.lp}`, must: [`${name(named.named.lp)} keeps the most of its sampled tokens alive at 24 h`, `(${named.named.b.alive} alive of ${named.named.b.known} observed)`], mustNot: [] });
      else if (named.few) expect.push({ path: "/", def, what: `launchpads card (${def}): one launchpad passes, none named`, must: [FEW], mustNot: ["keeps the most of its sampled tokens"] });
      else expect.push({ path: "/", def, what: `launchpads card (${def}): too few to name`, must: ["Too few tokens alive at 24 h to name a best launchpad"], mustNot: ["keeps the most of its sampled tokens"] });
    } else {
      const everRows = [...new Set(launches.map((p) => p.launchpad))].map((lp) => {
        const items = itemsOf(lp);
        const sw = items.reduce((a, x) => a + x.w, 0);
        return { lp, pct: (items.filter((x) => x.l.ever).reduce((a, x) => a + x.w, 0) / sw) * 100, k: items.filter((x) => x.l.ever).length, n: items.length, b: backed(items.map((x) => ({ alive: x.l.ever, known: true, w: x.w, window: windowOf(x.p) }))) };
      });
      const named = top(everRows, (x) => x.pct);
      const pf = everRows.find((x) => x.lp === "pump-fun");
      const must = [`ever had a real market (no launchpad has ${MIN_ALIVE} tokens alive at 24 h yet)`, ...everRows.filter((x) => x.lp === "pump-fun").map((x) => `${pctText(x.pct)} · ${x.k} of ${big(x.n)}`)];
      if (named.named) must.push(`${name(named.named.lp)}: ${pctText(named.named.pct)} of tokens ever had a real market, the most of any launchpad`);
      else if (pf) must.push(`pump.fun: ${pctText(pf.pct)} of tokens ever had a real market; ${named.few ? FEW : "too few tokens to name the launchpad with the most"}`);
      expect.push({ path: "/", def, what: `launchpads card (${def}): mode ever alive${named.named ? `, best ${named.named.lp}` : ", none named"}`, must, mustNot: ["keeps the most of its sampled tokens alive at 24 h"] });
    }
  }
  /* Weekly: the days of the week the daily capture covered (daily capture: the 24 h before its earliest captured_at;
   * catch-up: the span of its pools' creation times), whole days */
  {
    const wkc = cache.get(`weekly:${def}`)?.current;
    if (wkc) {
      const from = Date.parse(wkc.from) / 1000, to = Date.parse(wkc.to) / 1000;
      const spans: Array<[number, number]> = [];
      const startOf = new Map<string, number>();
      /* windows in absolute time (8 December 2026) carry their span; the older ones as before */
      for (const w of new Set(used.filter((x) => x.capture_window).map((x) => x.capture_window!))) { const [a, b] = w.split("/").map(Date.parse); spans.push([a / 1000, b / 1000]); }
      for (const p of used.filter((x) => x.capture_kind === "daily" && x.launchpad !== "pumpswap" && !x.capture_window)) { const d = p.captured_at.slice(0, 10), t = Date.parse(p.captured_at) / 1000; startOf.set(d, Math.min(startOf.get(d) ?? Infinity, t)); }
      for (const t of startOf.values()) spans.push([t - 86_400, t]);
      const cu = new Map<string, [number, number]>();
      for (const p of used.filter((x) => x.capture_kind === "catchup" && !x.capture_window)) { const t = Date.parse(p.created_at) / 1000, r0 = cu.get(p.cohort_day) ?? [Infinity, -Infinity]; cu.set(p.cohort_day, [Math.min(r0[0], t), Math.max(r0[1], t)]); }
      spans.push(...cu.values());
      /* covered seconds: walk the clipped spans in order */
      const cl = spans.map(([a, b]) => [Math.max(a, from), Math.min(b, to)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
      let tot = 0, end = -Infinity;
      for (const [a, b] of cl) { if (b <= end) continue; tot += b - Math.max(a, end); end = b; }
      /* days captured (8 December 2026): the days the "Launches per day" chart fills, i.e. the UTC dates of the capture
       * windows' middles (cached launches) inside the week */
      const lw = (cache.get("launches")?.windows ?? []) as Array<{ window: string; from?: string; to?: string }>;
      const mids = new Set(lw.map((w) => {
        const day = w.window.split("|")[1];
        const a = w.from ? Date.parse(w.from) : Date.parse(day + "T00:00:00Z"), b = w.to ? Date.parse(w.to) : a + 86_400_000;
        return b > a ? new Date((a + b) / 2).toISOString().slice(0, 10) : null;
      }).filter((x): x is string => !!x && x >= wkc.from.slice(0, 10) && x < wkc.to.slice(0, 10)));
      const hours = tot / 3600, daysCap = mids.size;
      add(`${def}: weekly hours covered by the daily capture`, wkc.capturedHours ?? null, hours, "h");
      add(`${def}: weekly days captured (of 7)`, wkc.capturedDays ?? null, daysCap, "");
      expect.push({ path: "/", def, what: `weekly card (${def}): ${daysCap} of 7 days`, must: [...(daysCap < 7 ? ["Partial week"] : [])], mustNot: [`${daysCap} of 7 days captured`, "best launchpad, ", "best launchpad: too few tokens to name one"] });
      if (def === "strict") expect.push({ path: "/weekly", what: `weekly page: ${daysCap} of 7 days`, must: [`${daysCap} of 7 days captured`, ...(daysCap < 7 ? ["Partial week", `This week it was captured on ${daysCap} of the 7 days (${Math.round(hours)} h of capture windows)`] : [])], mustNot: [] });
      if (daysCap < 7) expect.push({ path: "/", def, what: `weekly card tooltip (${def})`, must: [`Captured on ${daysCap} of the 7 days (${Math.round(hours)} h of capture windows)`], mustNot: [] });
    }
  }
  if (def === "strict") {
    /* Odds card: the 10× sentence under the "1 in N" rule */
    const items = lotterySet(-Infinity, Infinity);
    const r = share(items.map((i) => ({ hit: i.m >= 10, w: i.w })));
    expect.push({ path: "/", what: "odds card: rows, no bars", must: ['class="ex-odds"'], mustNot: ["linear-gradient(90deg,#9945FF,#14F195)"] });
    if (r.k >= MIN_POINT) expect.push({ path: "/", what: "odds card: 10× point estimate", must: [`1 in ${big(100 / r.pct)} new tokens reached 10× their price in minutes 5–15`], mustNot: [] });
    else if (r.k) expect.push({ path: "/", what: `odds card: 10× ${r.k} token(s)`, must: [`${r.k} of ${big(items.length)} measured tokens reached 10× their price in minutes 5–15.`, `Even in the most optimistic reading, no better than about 1 in ${big(100 / r.high)}`], mustNot: [] });
    else expect.push({ path: "/", what: "odds card: 10× none", must: [`None of ${big(items.length)} measured new tokens reached 10×`], mustNot: [] });
    expect.push({ path: "/", what: "Method strip and Weekly wording", must: ["A token counts as alive while it has real volume and trades over the past 24 h", "base: their price in minutes 5–15"], mustNot: ["Sample", "published Mondays", "real buyers in the hour", "launch price"] });
  }
  /* lifespans */
  const h = cache.get(`highlights:${def}`);
  const allLaunch = launches.map((p) => ({ p, l: lifeOf(p) }));
  const longest = allLaunch.filter((x) => x.l.alive).sort((a, b) => b.l.hours - a.l.hours).slice(0, 3);
  const fastest = today.filter((x) => x.l.ever && !x.l.alive).sort((a, b) => a.l.hours - b.l.hours).slice(0, 3);
  longest.forEach((x, i) => { add(`${def}: Overview longest alive #${i + 1} (h): $${SYM(x.p)} (page $${h?.longestList?.[i]?.symbol})`, h?.longestList?.[i]?.hours, x.l.hours, "h"); if (h?.longestList?.[i]?.address !== x.p.token_address) rule.push(`${def} longest #${i + 1}: page ${h?.longestList?.[i]?.symbol}, independent ${SYM(x.p)}`); });
  fastest.forEach((x, i) => { add(`${def}: Overview fastest death #${i + 1} (h): $${SYM(x.p)} (page $${h?.fastestList?.[i]?.symbol})`, h?.fastestList?.[i]?.hours, x.l.hours, "h"); if (h?.fastestList?.[i]?.address !== x.p.token_address) rule.push(`${def} fastest #${i + 1}: page ${h?.fastestList?.[i]?.symbol}, independent ${SYM(x.p)}`); });
  /* weekly card: ever alive (the other numbers are checked above) */
  const wk = cache.get(`weekly:${def}`)?.current;
  if (wk) {
    const g = launches.filter((p) => Date.parse(p.created_at) >= Date.parse(wk.from) && Date.parse(p.created_at) < Date.parse(wk.to));
    add(`${def}: Overview weekly card, ever had a real market (%)`, wk.everAlive?.pct, g.length ? share(g.map((p) => ({ hit: lifeOf(p).ever, w: weight(p) }))).pct : null, "%");
  }
}

/* ---------- Survival page parts (5 December 2026), written again ----------
 * Funnel of new launches (PumpSwap out), weighted: ever traded (any minute candle), ever alive, alive at 1/24/168 h (KM,
 * shown with >= MIN_ALIVE alive). Early-ending lines: ever alive and graduated counts per launchpad.
 * Week-over-week deltas only when both weeks have 7 captured days. */
for (const def of ["strict", "default"] as Def[]) {
  const s = cache.get(`survival:${def}`);
  const L = measured.filter((p) => p.launchpad !== "pumpswap").map((p) => ({ p, w: weight(p), l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
  const fa = s?.funnelAll;
  const stage = (id: string) => fa?.stages.find((x: { id: string }) => x.id === id);
  add(`${def}: Survival funnel, launched`, fa?.launched, L.length, "");
  const traded = share(L.map((x) => ({ hit: (candles.get(x.p.address)?.length ?? 0) > 0, w: x.w })));
  add(`${def}: Survival funnel, ever traded (%)`, stage("traded")?.pct, traded.pct, "%");
  add(`${def}: Survival funnel, ever traded (tokens)`, stage("traded")?.k, traded.k, "");
  const ev = share(L.map((x) => ({ hit: x.l.ever, w: x.w })));
  add(`${def}: Survival funnel, ever alive (%)`, stage("ever")?.pct, ev.pct, "%");
  for (const [id, h] of [["h1", 1], ["h6", 6], ["h24", 24], ["d3", 72], ["d7", 168]] as const) {
    const a = aliveCount(L, h);
    add(`${def}: Survival funnel, alive at ${h} h (%; "–" under ${MIN_ALIVE}: ${a})`, stage(id)?.pct ?? null, gate(a, km(L, h) * 100), "%");
    add(`${def}: Survival funnel, alive at ${h} h (tokens)`, stage(id)?.k, a, "");
  }
  for (const c of s?.curves ?? []) {
    const items = measured.filter((p) => p.launchpad === c.launchpad).map((p) => ({ p, l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
    /* Q&A "Why do <launchpad> tokens die so fast?": a line that ends by 3 h, >= MIN_ALIVE ever alive, >= 80 % of them graduated */
    if (def === "strict" && c.launchpad !== "pumpswap") {
      const everN = items.filter((x) => x.l.ever).length;
      const gradN = items.filter((x) => x.l.ever && (Number(x.p.curve_completed) === 1 || (!!x.p.migrated_pool && x.p.migrated_pool !== x.p.address))).length;
      const lastShown = HOURS.filter((h) => aliveCount(items, h) >= MIN_ALIVE).at(-1) ?? -1;
      const lpName = ({ "pump-fun": "pump.fun", "meteora-dbc": "Meteora DBC", "raydium-launchlab": "Raydium LaunchLab", "bags-fm": "Bags", "letsbonk-fun": "LetsBonk", moonit: "Moonit" } as Record<string, string>)[c.launchpad] ?? c.launchpad;
      if (everN >= MIN_ALIVE && lastShown <= 3 && gradN / everN >= 0.8) expect.push({ path: "/survival", what: `Q&A: why ${lpName} dies fast`, must: [`Of ${lpName} tokens in our sample, ${everN} ever had a real market, and ${gradN} of them had graduated`, `${aliveCount(items, 1)} were still alive at 1 h and ${aliveCount(items, 3)} at 3 h`], mustNot: [] });
      else expect.push({ path: "/survival", what: `Q&A: no early-death answer for ${lpName}`, must: [], mustNot: [`Why do ${lpName} tokens die so fast?`] });
    }
    add(`${def}: ${c.launchpad} ever alive (tokens, line note)`, c.everK, items.filter((x) => x.l.ever).length, "");
    add(`${def}: ${c.launchpad} ever alive and graduated (tokens)`, c.everGraduated, items.filter((x) => x.l.ever && (Number(x.p.curve_completed) === 1 || (!!x.p.migrated_pool && x.p.migrated_pool !== x.p.address))).length, "");
  }
  if (def === "strict") {
    const wkc = cache.get("weekly:strict");
    const whole = wkc?.current?.capturedDays === 7 && wkc?.previous?.capturedDays === 7;
    expect.push({ path: "/survival", what: `week over week ${whole ? "shown" : "hidden"} (${wkc?.current?.capturedDays} and ${wkc?.previous?.capturedDays} captured days)`, must: whole ? ["w/w"] : [], mustNot: whole ? [] : ["w/w"] });
  }
}

/* ---------- Token report, written again: 3 tokens from the sample (seeded), 2 ages each ----------
 * One launchpad, plain counts: A = the largest grid hour not after the token's age (PumpSwap: since graduation, the
 * pool's creation), needing >= MIN_ALIVE alive; for each later grid hour B, n = tokens alive at A read at least B hours
 * after creation, k = those alive at B, share = k / n, shown with k >= MIN_ALIVE; headline at the last shown B; horizons
 * A+1, A+3, A+6, A+12, 24 h, 2, 3, 7 d and B where shown; half gone = the first shown B with k / n <= 0.5; Wilson
 * interval on k and n. Otherwise "too few" with the count. Ages: at the token's last read, and a seeded age inside the
 * observed span (most tokens are read past the end of the curve). */
const { outlook, pairTargets } = await import("../../lib/core/outlook.ts");
{
  const argv = process.argv.slice(2);
  let tseed = argv.includes("--seed") ? Number(argv[argv.indexOf("--seed") + 1]) : 20261204;
  const r = () => ((tseed = (tseed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
  console.log("\nToken report (3 sampled tokens, page = the report's function on the cached counts, independent = the sample):");
  for (const lp of ["pump-fun", "meteora-dbc", "raydium-launchlab"]) {
    const list = measured.filter((p) => p.launchpad === lp);
    const p = list[Math.floor(r() * list.length)];
    const age0 = (Date.parse(p.observed_at!) - Date.parse(p.created_at)) / 3_600_000;
    for (const [which, age] of [["at last read", age0], ["seeded age", r() * Math.min(age0, 30)]] as const) {
      for (const def of ["strict", "default"] as Def[]) {
        const curve = cache.get(`survival:${def}`)?.curves.find((c: { launchpad: string }) => c.launchpad === lp);
        const page = curve ? outlook(age, curve.pairs, curve.aliveByHour) : null;
        const items = measured.filter((x) => x.launchpad === lp).map((x) => ({ p: x, l: life(x.address, Date.parse(x.created_at) / 1000, Date.parse(x.observed_at!) / 1000, def), span: (Date.parse(x.observed_at!) - Date.parse(x.created_at)) / 3_600_000 }));
        const a = HOURS.filter((x) => x <= age).at(-1) ?? 0;
        const kn = (b: number) => { const n = items.filter((x) => aliveAt(x.l, a) && x.span >= b); return { k: n.filter((x) => aliveAt(x.l, b)).length, n: n.length }; };
        /* the horizons the cache keeps for A (lib/core/outlook.ts pairTargets, 14 December 2026) */
        const later = pairTargets(a).filter((x) => x > a && kn(x).k >= MIN_ALIVE);
        const label = `${def}: token $${SYM(p)} (${lp}, ${which} ${age.toFixed(1)} h)`;
        if (aliveCount(items, a) < MIN_ALIVE || !later.length) {
          const at = aliveCount(items, a) < MIN_ALIVE ? a : HOURS.find((x) => x > a) ?? a;
          add(`${label} too few: k at ${at} h`, page?.kind === "tooFew" ? page.k : null, at === a ? aliveCount(items, a) : kn(at).k, "");
          if (page?.kind !== "tooFew") rule.push(`${label}: page shows a share, independent says too few`);
          continue;
        }
        const b = later.at(-1)!, hk = kn(b), hci = wilsonPct(hk.k / hk.n, hk.n);
        const head = page?.kind === "ok" ? page.head : null;
        add(`${label} horizon ${a}→${b} h: end (h)`, page?.kind === "ok" ? page.to : null, b, "");
        add(`${label} headline k`, head?.k ?? null, hk.k, "");
        add(`${label} headline n`, head?.n ?? null, hk.n, "");
        add(`${label} headline share = k / n (%)`, head ? head.share * 100 : null, (hk.k / hk.n) * 100, "%");
        add(`${label} headline 95% CI low (%)`, head?.low ?? null, hci.low, "%");
        add(`${label} headline 95% CI high (%)`, head?.high ?? null, hci.high, "%");
        const wanted = new Set([a + 1, a + 3, a + 6, a + 12, 24, 48, 72, 168, b]);
        const shown = later.filter((y) => wanted.has(y));
        if (page?.kind === "ok" && page.horizons.map((h) => h.to).join(",") !== shown.join(",")) rule.push(`${label}: horizons page ${page.horizons.map((h) => h.to)}, independent ${shown}`);
        for (const x of shown) {
          const c = kn(x), h = page?.kind === "ok" ? page.horizons.find((y) => y.to === x) : undefined;
          add(`${label} ${a}→${x} h: share = k / n (%)`, h ? h.share * 100 : null, (c.k / c.n) * 100, "%");
          if (h && (h.k !== c.k || h.n !== c.n)) rule.push(`${label}: horizon ${x} h shows ${h.k} of ${h.n}, independent ${c.k} of ${c.n}`);
          if (c.k < MIN_ALIVE) rule.push(`${label}: horizon ${x} h shown with k=${c.k}`);
          /* an interval beside every share shown */
          if (h && !(Number.isFinite(h.low) && Number.isFinite(h.high))) rule.push(`${label}: horizon ${x} h without an interval`);
        }
        /* the curve from this age on: every point */
        if (page?.kind === "ok") for (const pt of page.forward) { const c = kn(pt.hours); if (pt.k !== c.k || pt.n !== c.n) rule.push(`${label}: curve at ${pt.hours} h shows ${pt.k} of ${pt.n}, independent ${c.k} of ${c.n}`); }
        const half = later.find((x) => kn(x).k / kn(x).n <= 0.5) ?? null;
        add(`${label} half gone at (h)`, page?.kind === "ok" ? page.halfGone?.at ?? null : null, half, "");
      }
    }
  }
}

/* ---------- no rebuilt pool in any number (4 December 2026) ----------
 * Every count the pages show must equal the count over daily-capture and catch-up pools; where the rebuild has pools
 * of that kind, the count with them would differ, so a leak shows. */
{
  const launchesUsed = measured.filter((p) => p.launchpad !== "pumpswap");
  for (const def of ["strict", "default"] as Def[]) {
    const s = cache.get(`survival:${def}`);
    const check = (what: string, page: unknown, mine: number) => { if (page !== mine) leaks.push(`${def} ${what}: page ${page}, daily-only ${mine}`); };
    check("Survival sample n (launches)", s?.launches, launchesUsed.length);
    check("Survival pools", s?.pools, measured.length);
    for (const c of s?.curves ?? []) check(`curve ${c.launchpad} n`, c.pools, measured.filter((p) => p.launchpad === c.launchpad).length);
    const first = used.reduce((m, p) => (p.created_at < m ? p.created_at : m), "9999");
    if (s?.days?.first && s.days.first < first) leaks.push(`${def} Survival "launched from" ${s.days.first} is before the first daily-capture pool ${first}`);
    const h = cache.get(`highlights:${def}`);
    const tokens = new Set(used.map((p) => p.token_address));
    for (const k of ["longest", "fastestDeath"]) if (h?.[k]?.address && !tokens.has(h[k].address)) leaks.push(`${def} Highlights ${k} ${h[k].address} is not a daily-capture token`);
    check("Highlights sampled", h?.sampled, launchesUsed.length);
  }
  for (const w of cache.get("launches")?.windows ?? []) if (!HEADLINE.has(String(w.kind))) leaks.push(`launches window ${w.window} is ${w.kind}`);
  for (const w of cache.get("degen:strict")?.windows ?? []) if (!String(w.window).startsWith("daily|")) leaks.push(`degen window ${w.window}`);
  for (const g of cache.get("launchpads")?.graduation ?? []) {
    const n = used.filter((p) => p.launchpad === g.launchpad).length;
    if (g.sampled !== n) leaks.push(`Graduation ${g.launchpad} sampled: page ${g.sampled}, daily-only ${n}`);
  }
  console.log(`\nRebuild of 23–30 Nov: ${rebuilt.length} pools stored, ${rebuilt.filter((p) => p.observed_at).length} measured; daily capture and catch-ups: ${used.length} stored, ${measured.length} measured.`);
  console.log(leaks.length ? `REBUILT POOLS IN NUMBERS: ${leaks.join("; ")}` : "No rebuilt pool in any number (every count matches the daily capture and catch-ups only).");
  console.log(rule.length ? `MINIMUM-ALIVE RULE BROKEN: ${rule.join("; ")}` : `Minimum-alive rule: every curve point, card and kill-zone bin shown has at least ${MIN_ALIVE} tokens alive, and every curve runs to its last such hour.`);
  if (leaks.length || rule.length) process.exitCode = 1;
}
console.log(above.length ? `\n1 h above ever alive: ${above.join("; ")}\n` : "\n1 h ≤ ever alive for every launchpad and both definitions (page and independent)\n");
if (above.length) process.exitCode = 1;

/* ---------- News (8 December 2026): no sample headlines, the Pulse today box, every news link in a new tab ---------- */
expect.push({ path: "/news", what: "news: Design layout, no sample headlines", must: ["What moved Solana today", "Solankos today", "Daily briefing", "Solana news", "CoinGecko insights", "news-hero"], mustNot: ["Sample headlines", "SAMPLE HEADLINES", "In Pulse data", "Read at ", "SOL ETF net flow"] });
/* 13 December 2026 (Matej): SOL ETF out of the story: not in the sidebar, the Overview or News; /etf goes to the Overview,
 * whose ETF card made way for "Does buying late pay?" (the data and the daily step stay, checked below) */
expect.push({ path: "/", what: "Overview: no SOL ETF, the buying-late card", must: ["Does buying late pay?", "Open odds"], mustNot: ['href="/etf"', "SOL ETF", "SoSoValue"] });
expect.push({ path: "/etf", what: "/etf goes to the Overview", must: ["How long does", "Does buying late pay?"], mustNot: ["Net flow · last day"] });
{
  const argv = process.argv.slice(2);
  const base = argv.includes("--page") ? argv[argv.indexOf("--page") + 1] : null;
  if (base) {
    const html = await (await fetch(base + "/news")).text();
    /* every article link goes to a new tab; images only from CoinGecko's own CDN */
    const links = [...html.matchAll(/<a [^>]*class="news-link[^"]*"[^>]*>/g)].map((m) => m[0]);
    const sameTab = links.filter((a) => !a.includes('target="_blank"')).length;
    const imgs = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]).filter((s) => !s.startsWith("/"));
    const foreign = imgs.filter((s) => !s.startsWith("https://assets.coingecko.com/") && !s.startsWith("https://coin-images.coingecko.com/"));
    console.log(`news: ${links.length} article links (${sameTab} not in a new tab), ${imgs.length} images (${foreign.length} not from CoinGecko)`);
    if (sameTab || foreign.length) process.exitCode = 1;
  }
}

/* ---------- SOL ETF, written again (8 December 2026) ----------
 * A day's total flow: SoSoValue's summary row, else the funds' sum when every fund has a value. Not published: no value,
 * or a non-zero value equal to the cent to the previous stored day's (total, or any fund's flow). A 0 is a published day
 * without flows. The page's KPIs use the last published day and count published days. */
{
  const dates = [...new Set([...etfFundRows.map((r) => r.date), ...etfSummaryRows.map((r) => r.date)])].sort();
  const fund = new Map(etfFundRows.map((r) => [`${r.ticker}|${r.date}`, r]));
  const summ = new Map(etfSummaryRows.map((r) => [r.date, r]));
  const totalFlow = (d: string) => {
    const t = summ.get(d)?.total_net_inflow;
    if (t !== null && t !== undefined) return Number(t);
    const rows = etfTickers.map((k) => fund.get(`${k}|${d}`));
    return etfTickers.length && rows.every((r) => r && r.net_inflow !== null && r.net_assets !== null) ? Math.round(rows.reduce((a, r) => a + Number(r!.net_inflow), 0) * 100) / 100 : null;
  };
  const cent = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Number(a) !== 0 && Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
  const mine = dates.map((d, i) => {
    const prev = dates[i - 1];
    const v = totalFlow(d);
    const copied = prev !== undefined && (cent(v, totalFlow(prev)) || etfTickers.some((k) => cent(fund.get(`${k}|${d}`)?.net_inflow, fund.get(`${k}|${prev}`)?.net_inflow)));
    return { d, v: copied ? null : v };
  });
  const pub = mine.filter((x) => x.v !== null);
  const page = cache.get("etf");
  const theirs = (page?.days ?? []).filter((x: { total: { flow: { value: number | null } } }) => x.total.flow.value !== null);
  add("SOL ETF: published days", theirs.length, pub.length, "");
  add("SOL ETF: published days without flows (0)", theirs.filter((x: { total: { flow: { value: number } } }) => x.total.flow.value === 0).length, pub.filter((x) => x.v === 0).length, "");
  add("SOL ETF: outflow days", theirs.filter((x: { total: { flow: { value: number } } }) => x.total.flow.value < 0).length, pub.filter((x) => x.v! < 0).length, "");
  add("SOL ETF: last published day's flow (M$)", theirs.at(-1) ? theirs.at(-1).total.flow.value / 1e6 : null, pub.at(-1) ? pub.at(-1)!.v! / 1e6 : null, "n");
  const lastDay = pub.at(-1)?.d;
  if (theirs.at(-1)?.date !== lastDay) { console.log(`SOL ETF WRONG: last published day on the page ${theirs.at(-1)?.date}, independent ${lastDay}`); process.exitCode = 1; }
  const dd = (x: string) => new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  /* the SOL ETF page left on 13 December 2026 (it goes to the Overview); the stored days are still checked above */
  void dd;
  console.log(`SOL ETF: ${dates.length} stored days, ${pub.length} published (${pub.filter((x) => x.v === 0).length} without flows), last ${lastDay ?? "none"}`);
}

/* ---------- Insight of the day, written again (8 December 2026) ----------
 * Every candidate's sentence from the numbers above (and two more here), the list of valid candidates and its order, the
 * day's pick by the rule (first valid after yesterday's in the fixed order, none of the last 7 days; else the one shown
 * longest ago), and the Market page showing that sentence with the same text in "Share on X". */
{
  const insWrong: string[] = [];
  /* Meteora DBC: graduations within 60 min of launch, n >= 30 */
  const mins = dbcGrads.map((g) => (Date.parse(g.migrated_created_at) - Date.parse(g.created_at)) / 60_000);
  if (mins.length >= 30) bothDefs("instant-graduation", { highlight: `${Math.round((mins.filter((m) => m <= 60).length / mins.length) * 100)}%`, text: "of Meteora DBC graduations happen within an hour of launch" });
  /* pump.fun graduation: status read at 24 h or older, weighted by launches, 5 graduates */
  const snap = new Map(statusRows.map((r) => [r.address, r.snap === null ? null : Number(r.snap)]));
  const statusAge = (p: (typeof pools)[number]) => { const s = snap.get(p.address) ?? null, c = p.age_hours_at_capture === null ? null : Number(p.age_hours_at_capture); return s !== null && c !== null && s > c ? s : c; };
  const eligible = measured.filter((p) => p.launchpad === "pump-fun" && Number(statusAge(p) ?? 0) >= 24);
  const isGrad = (p: (typeof pools)[number]) => Number(p.curve_completed) === 1 || (!!p.migrated_pool && p.migrated_pool !== p.address);
  const g = share(eligible.map((p) => ({ hit: isGrad(p), w: weight(p) })));
  if (eligible.filter(isGrad).length >= MIN_ALIVE) bothDefs("pump-graduation", { highlight: `${g.pct.toFixed(1)}%`, text: "of pump.fun launches graduate" });
  const ORDER = ["never-alive", "first-hour", "median-life", "instant-graduation", "ever-alive", "pump-graduation", "lottery-2x", "launchpad-of-day", "gt-score", "early-trading", "bags-liquidity", "chasing"];
  const dayIso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const today = dayIso(Date.now());
  const back = (day: string, n: number) => dayIso(Date.parse(day) - n * 86_400_000);
  for (const def of ["strict", "default"] as Def[]) {
    const list: Array<{ id: string; highlight: string; text: string; n?: string; note: string; link: string }> = cache.get(`overview:${def}`)?.insights ?? [];
    const mine = ORDER.filter((id) => ins.has(`${def}|${id}`));
    const theirs = list.map((i) => i.id);
    if (mine.join() !== theirs.join()) insWrong.push(`${def} insights: valid candidates differ (page ${theirs.join(", ") || "none"}; independent ${mine.join(", ") || "none"})`);
    let same = 0;
    for (const i of list) {
      const m = ins.get(`${def}|${i.id}`);
      if (m && (m.highlight !== i.highlight || m.text !== i.text)) insWrong.push(`${def} insight ${i.id}: page "${i.highlight} ${i.text}", independent "${m.highlight} ${m.text}"`);
      else if (m) same += 1;
      if (!/n=\d/.test(`${i.n ?? ""} ${i.note}`)) insWrong.push(`${def} insight ${i.id}: no n`);
      if (["gt-score", "early-trading", "chasing"].includes(i.id) && !i.note.includes("A correlation, not a cause.")) insWrong.push(`${def} insight ${i.id}: a comparison without "A correlation, not a cause."`);
      if (/\d×? as often|\d× gap/.test(i.text)) insWrong.push(`${def} insight ${i.id}: a ratio in the sentence`);
    }
    console.log(`insights ${def}: ${list.length} valid of ${ORDER.length} candidates, ${same} sentences equal to the independent ones`);
    /* the pick, written again */
    const picks: Record<string, string> = cache.get(`insight-picks:${def}`)?.picks ?? {};
    const pickFor = (day: string) => {
      const valid = ORDER.filter((id) => mine.includes(id));
      if (!valid.length) return null;
      const recent = new Set([1, 2, 3, 4, 5, 6, 7].map((n) => picks[back(day, n)]).filter(Boolean));
      const prev = picks[back(day, 1)], at = prev ? ORDER.indexOf(prev) : -1;
      const next = [...ORDER.slice(at + 1), ...ORDER.slice(0, at + 1)].filter((id) => valid.includes(id)).find((id) => !recent.has(id));
      if (next) return next;
      const lastShown = (id: string) => Math.max(-1, ...Object.entries(picks).filter(([d, x]) => x === id && d < day).map(([d]) => Date.parse(d)));
      return valid.reduce((a, b) => (lastShown(b) < lastShown(a) ? b : a));
    };
    const shown = mine.includes(picks[today]) ? picks[today] : pickFor(today);
    if (!picks[today]) insWrong.push(`${def} insight picks: none stored for ${today}`);
    else if (mine.includes(picks[today]) && picks[today] !== pickFor(today)) console.log(`  note: ${def} pick for ${today} (${picks[today]}) was stored with the candidates valid then; by today's it would be ${pickFor(today)}`);
    const days = Object.keys(picks).sort();
    for (const d of days) for (let n = 1; n <= 7; n++) if (picks[back(d, n)] === picks[d] && mine.length > 7) insWrong.push(`${def} insight picks: ${picks[d]} on ${back(d, n)} and again on ${d} with ${mine.length} valid`);
    console.log(`  ${def}: today's insight ${shown ?? "none"} (stored: ${days.map((d) => `${d} ${picks[d]}`).join(", ") || "none"})`);
    const it = list.find((i) => i.id === shown);
    if (it) {
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");
      expect.push({ path: "/market", def, what: `insight of the day (${def}): ${it.id}`, must: [esc(it.highlight), esc(it.text), esc(`text=${encodeURIComponent(`${it.highlight} ${it.text}${it.n ? ` (${it.n})` : ""}. Data by CoinGecko API, via Solankos `)}`)], mustNot: it.link && it.link !== "/" ? [`${encodeURIComponent(it.link)}"`] : [] });
      /* "Share on X" links to the landing page, whose shared card is today's insight (8 December 2026) */
    }
  }
  console.log(insWrong.length ? `INSIGHTS WRONG: ${insWrong.join("; ")}` : "insights: every candidate equals its independent sentence, every pick follows the rule");
  if (insWrong.length) process.exitCode = 1;
}

const fmt = (v: number | null, unit: string) => (v === null || !Number.isFinite(v) ? "–" : unit === "%" ? `${v.toFixed(2)}%` : unit === "×" ? `${v.toFixed(2)}×` : unit === "h" ? `${v.toFixed(2)} h` : unit === "1in" ? `1 in ${v.toFixed(1)}` : unit === "n" ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"));
console.log("| Number | Page | Independent | Difference |\n|---|---:|---:|---:|");
let bad = 0;
for (const [label, page, mine, unit] of rows) {
  const diff = page === null || mine === null ? null : mine - page;
  /* "1 in N" and effective n: relative tolerance 0.1 % (N runs into the hundreds) */
  const off = diff !== null && Math.abs(diff) > (unit === "1in" || unit === "n" ? Math.abs(page!) * 0.001 : unit === "%" ? 0.01 : unit === "h" ? 0.01 : unit === "×" ? 0.01 : 0.5);
  /* both empty ("–" on the page and here) is a match too */
  const missing = diff === null && (page === null) !== (mine === null) && !label.includes("(info)");
  if (off || missing) bad += 1;
  console.log(`| ${label} | ${fmt(page, unit)} | ${fmt(mine, unit)} | ${missing ? "**one side empty**" : diff === null ? "–" : `${off ? "**" : ""}${unit === "" ? Math.round(diff) : diff.toFixed(3)}${off ? "**" : ""}`} |`);
}
/* a number that differs fails the audit (14 December 2026: it was only printed) */
if (bad) process.exitCode = 1;
console.log(`\n${bad ? `${bad} numbers differ` : "all compared numbers match"} (tolerance 0.01 for %, h and ×; 0.1 % for "1 in N" and effective n; 0.5 for counts)`);

/* ---------- Token report: a token whose own pools traded in the last 24 h is never "Dead" (8 December 2026) ----------
 * TRUMP and Pistacio read "Dead" one day before: day-old cached candles. Independently, through scripts/cg.ts: the
 * token's top pools where it is the base token; the strict bar met on any of them (24 h volume >= $5,000, 24 h trades
 * >= 25, 6 h volume >= 1/24 of the bar) means the live page must not say "Dead". A few well-known tokens and the
 * newest sampled pump.fun token; with --page only (a handful of CoinGecko calls).
 * Age (8 December 2026): an age only when the launch is known, i.e. the oldest top pool is a sampled launchpad's, or a
 * graduated pump.fun token (a PumpSwap pool and a pump.fun pool or "pump" mint) has CoinGecko's graduation time
 * (Token Info launchpad_details.completed_at). Otherwise the page shows "Oldest pool" and no "Age" card. */
{
  const argv = process.argv.slice(2);
  const base = argv.includes("--page") ? argv[argv.indexOf("--page") + 1] : null;
  if (base) {
    try { process.loadEnvFile(resolve(import.meta.dirname, "../../.env")); } catch { /* the key may already be set */ }
    const { cg } = await import("../cg.ts");
    const fresh = pools.filter((p) => p.launchpad === "pump-fun" && (p.capture_kind === "daily" || p.capture_kind === "catchup")).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
    const tokens: Record<string, string> = {
      TRUMP: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", Pistacio: "FZqdw6oSDCbHtKYxmhnfbi97SnyVy8jaYpdCoMrrjKa2", BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", POPCAT: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", neet: "Ce2gx9KGXJ6C9Mp5b5x1sn9Mg87JwEbrQby4Zqo3pump",
      ...(fresh ? { "newest sampled pump.fun": fresh.token_address } : {}),
      /* graduated pump.fun, with CoinGecko's graduation time (2 Dec 2026) */
      "graduated TIT": "3kBoWjnbVrfHiPtj1D6GQk5ARKkPYkjAYCPnMXvipump",
      /* a young pump.fun token that died, and one never alive (2 Dec 2026 sample) */
      "dead young jelq": "2ZxSEvE7uUkfcXtm5Fofx2nDoN1vdv5ZJNMqHtirLaSj", "never alive MAPLE": "CH4jaTQSrYkrAV99V2taD7bqyXbV1RUMAinxmgLPt9gk",
      /* alive states (14 December 2026): a young pump.fun token, an alive graduate, a survivor, a LaunchLab token */
      "alive ALBINOMAS": "FgQTDm1BcDRcbF2CCRyoKeuXbFas9qnkhTFmCEFjpump", "alive graduate Snowloop": "6exBe7DWtZrpJvwELS6tHFkp42LXY5qisxVeCZBipump",
      "survivor FUNNY": "GVzhPxhxLNBvV7jQJBBa5RvzGexxm6PxcE2NGohLpump", "LaunchLab MIND": "B4mZYEhe19Q3BsFB8ukG7sf8f3AKcA6CoRp7pPDBUray",
    };
    /* v2 layout (9 December 2026): every card always there, in this order; the status word once (the Status KPI) */
    /* v3 (13 December 2026): Details in this order; price and buy / sell side by side (a one-line module when empty) */
    const ORDER = [/>Price and volume/, /Buy \/ sell pressure/, />Holders</, />Liquidity</, />Top (?:\d+ )?traders?(?: by realized profit)?</, />Pools</];
    /* Token report v2 (9 December 2026), checked independently on the same live page:
     * - volume half-life: the base-token top pools by 24 h volume (the first, plus any with >= 5% of the total, at most
     *   2), their hourly candles added up by hour, the last 72 complete hours with trades; a least-squares slope of
     *   ln(volume) coded here again; "halving" only when it slopes down with >= 24 points;
     * - buys and sells per window: the top pools' counts added up (6 h and 24 h within 3% + 5, the page is read first);
     * - holder distribution: the four shares add up to about 100%;
     * - CoinGecko calls per report (footer), target <= 8. */
    const fitHalfLife = (lists: number[][][]) => {
      const by = new Map<number, number>();
      for (const l of lists) for (const c of l) by.set(c[0], (by.get(c[0]) ?? 0) + c[5]);
      const to = Math.floor(Date.now() / 3_600_000) * 3600, from = to - 72 * 3600;
      const pts = [...by].filter(([t, v]) => t >= from && t < to && v > 0);
      if (pts.length < 24) return "Too little trading";
      const n = pts.length, sx = pts.reduce((a, [t]) => a + (t - from) / 3600, 0), sy = pts.reduce((a, [, v]) => a + Math.log(v), 0);
      const sxy = pts.reduce((a, [t, v]) => a + ((t - from) / 3600) * Math.log(v), 0), sxx = pts.reduce((a, [t]) => a + ((t - from) / 3600) ** 2, 0);
      const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
      return slope >= 0 ? "Volume growing" : Math.log(2) / -slope;
    };
    const shown = (text: string) => (/^[\d.]+h$/.test(text) ? Number(text.slice(0, -1)) : /^[\d.]+d$/.test(text) ? Number(text.slice(0, -1)) * 24 : text);
    /* the start page (no calls): Try one (newest sampled pump.fun token, BONK), today's sample, What you get */
    expect.push({ path: "/token", what: "Token report start page", must: ["Try one", "From our latest sample", "What you get", "What usually happens", "Its whole life", `/token?address=${tokens.BONK}`, "sample updated"], mustNot: ["cached for 5 minutes", "Each report is read live", "tk-pill", "Too many reports"] });
    const wrong: string[] = [];
    console.log("\nToken report: active tokens are never dead (strict, live):");
    for (const [name, address] of Object.entries(tokens)) {
      const html = await (await fetch(`${base}/token?address=${address}`, { headers: { cookie: "pulse_def=strict", "x-forwarded-for": `10.9.9.${Math.floor(Math.random() * 250)}` } })).text();
      const body = (await cg(`/onchain/networks/solana/tokens/${address}`, { include: "top_pools" })).body as { included?: Array<{ type: string; attributes: Record<string, any>; relationships?: Record<string, any> }> } | null;
      const own = (body?.included ?? []).filter((x) => x.type === "pool" && x.relationships?.base_token?.data?.id === `solana_${address}`);
      const active = own.find((p) => {
        const v24 = Number(p.attributes.volume_usd?.h24 ?? 0), v6 = Number(p.attributes.volume_usd?.h6 ?? 0);
        const tx = Number(p.attributes.transactions?.h24?.buys ?? 0) + Number(p.attributes.transactions?.h24?.sells ?? 0);
        return v24 >= 5_000 && tx >= 25 && v6 >= 5_000 / 24;
      });
      const info = (await cg(`/onchain/networks/solana/tokens/${address}/info`, {})).body as { data?: { attributes?: Record<string, any> } } | null;
      const lpd = info?.data?.attributes?.launchpad_details;
      const oldest = own.reduce<(typeof own)[number] | null>((a, b) => (!a || Date.parse(b.attributes.pool_created_at) < Date.parse(a.attributes.pool_created_at) ? b : a), null);
      const oldestDex = String(oldest?.relationships?.dex?.data?.id ?? "");
      const isGrad = own.some((p) => p.relationships?.dex?.data?.id === "pumpswap") && (oldestDex === "pump-fun" || address.endsWith("pump"));
      const ageKnown = isGrad ? !!(lpd?.completed && lpd?.completed_at) : ["pump-fun", "letsbonk-fun", "raydium-launchlab", "meteora-dbc", "bags-fm", "moonit"].includes(oldestDex);
      if (!own.length && html.includes("CoinGecko doesn't track a pool for this token yet")) { console.log(`  ${name}: no pool listed, the page says so (no report to check)`); continue; }
      /* Token report v3 (13 December 2026): the fate card says the status (data-status) and the state (data-state) */
      const status = html.match(/class="fc" data-state="[A-Z_]+" data-status="([^"]+)"/)?.[1] ?? "no status";
      const state = html.match(/class="fc" data-state="([A-Z_]+)"/)?.[1] ?? "none";
      const bad = active && status === "Dead";
      if (bad) wrong.push(`${name} is "Dead" though ${active.attributes.name} traded $${Math.round(Number(active.attributes.volume_usd.h24)).toLocaleString("en-US")} in 24 h`);
      /* launch not known → the chip under the name says "oldest pool …", no age in hours; known → "… old" */
      const chip = html.match(/tk3-chip-t">([^<]+)</)?.[1] ?? "";
      /* an established token shows what makes it established (14 December 2026): "Listed on CoinGecko · rank #…" */
      const ageCard = /^Listed on CoinGecko/.test(chip) ? "Listed" : /^oldest pool \d/.test(chip) ? "Oldest pool" : / old$/.test(chip) ? "Age" : isGrad && /graduated$/.test(chip) ? "Graduated" : "none";
      /* the fate state against what the pools say (14 December 2026, "How we label a token"): a graduate that is dead or
       * never alive is D, an alive one is A, a survivor or E; alive with no launch to place: E past 30 days with a coin
       * page, a survivor past 7 days, else A; a young live token of a sampled launchpad is A; never "Outside our curves" */
      const oldestH = (Date.now() - Date.parse(oldest?.attributes.pool_created_at ?? "")) / 3_600_000;
      const coinPage = !!(info?.data?.attributes?.coingecko_coin_id);
      const youngSampled = ageKnown && !isGrad && oldestH < 168;
      if (isGrad && status !== "Alive" && state !== "GRADUATED") wrong.push(`${name}: graduated and not alive, but the fate card is ${state}`);
      if (status === "Alive" && ["GRADUATED", "DEAD", "NEVER_ALIVE"].includes(state)) wrong.push(`${name}: alive, but the fate card is ${state}`);
      const expectNoLaunch = oldestH > 720 && coinPage ? "ESTABLISHED" : oldestH > 168 ? "SURVIVOR" : "ALIVE";
      if (!ageKnown && status === "Alive" && !isGrad && state !== expectNoLaunch) wrong.push(`${name}: no launch to place, alive, oldest pool ${Math.round(oldestH)} h${coinPage ? ", coin page" : ""}, but the fate card is ${state} (expected ${expectNoLaunch})`);
      if (youngSampled && status === "Alive" && state !== "ALIVE") wrong.push(`${name}: young and alive on a sampled launchpad, but the fate card is ${state}`);
      if (/Outside our curves|Older than our curves reach/.test(html)) wrong.push(`${name}: still says "Outside our curves"`);
      /* 14 December 2026: every report has the way back and another address, and the GT Score question */
      if (state !== "none" && (!html.includes("← All tokens") || !html.includes("Paste another Solana token address"))) wrong.push(`${name}: no "← All tokens" line`);
      if (state !== "none" && !html.includes("What is the GT Score?")) wrong.push(`${name}: no "What is the GT Score?" in About`);
      const small = html.includes("A record of similar tokens, not a forecast");
      if (state !== "none" && !small) wrong.push(`${name}: fate card without "A record of similar tokens, not a forecast"`);
      /* traits: alive states and, from 14 December 2026, a token with no real market (yet or ever) */
      if (!["ALIVE", "SURVIVOR", "NO_MARKET_YET", "NEVER_ALIVE"].includes(state) && html.includes("How tokens like this one did")) wrong.push(`${name}: a trait list in state ${state}`);
      /* under 24 h with no real market: "No real market yet", never "Never alive" (14 December 2026) */
      if (state === "NO_MARKET_YET" && (!html.includes("No real market yet") || /fc-state-word[^>]*>Never alive/.test(html))) wrong.push(`${name}: no real market yet, but the card does not say so`);
      if (state === "NEVER_ALIVE" && html.includes("fc-dots")) wrong.push(`${name}: never alive still draws the 100 dots`);
      if (/Too many reports/.test(html)) wrong.push(`${name}: the old limit text`);
      if (["ALIVE", "SURVIVOR"].includes(state) && !html.includes("Right now · not part of our survival math")) wrong.push(`${name}: live signals without their label`);
      /* 14 December 2026: a graduate's status is not mixed with its curve; B's axis is fitted and says so; C names $ */
      if (state === "GRADUATED" && (/ · left the /.test(html) || !/fc-state-word">Graduated to /.test(html))) wrong.push(`${name}: graduate's status line not "Graduated to …"`);
      if (state === "DEAD" && html.includes("fc-plot-b") && !html.includes("% of all launches still alive")) wrong.push(`${name}: B curve without its axis label`);
      if (state === "NEVER_ALIVE" && /reached \d[\d,]* volume/.test(html)) wrong.push(`${name}: definition without "$"`);
      /* the price chart is the token's life (young, dead or never alive), never a chart of two points */
      const lifeChart = html.includes("Price and volume, life, "), lifeLine = /Too few trades for a chart|CoinGecko returns no traded candles/.test(html);
      if (["DEAD", "NEVER_ALIVE"].includes(state) && ageKnown && !lifeChart && !lifeLine) wrong.push(`${name}: ${state} but the price chart is not its life`);
      if (state === "DEAD" && lifeChart && !html.includes("died · ")) wrong.push(`${name}: life chart without the death mark`);
      const badAge = ageCard === "Listed" ? state !== "ESTABLISHED" : ageKnown ? !["Age", "Graduated"].includes(ageCard) : !(ageCard === "Oldest pool" || (isGrad && ageCard === "Graduated")) || /last real trade \d/.test(html);
      if (badAge) wrong.push(`${name}: launch ${ageKnown ? "known" : "not known"} (oldest top pool ${oldestDex}${isGrad ? `, graduated, completed_at ${lpd?.completed_at ?? "none"}` : ""}) but the page shows "${ageCard}"`);
      /* buys and sells: the page's four windows against the pools' own counts, read after the page (no trade in 24 h: one line) */
      const sums = Object.fromEntries(["m5", "h1", "h6", "h24"].map((w) => [w, own.reduce((a, p) => ({ buys: a.buys + Number(p.attributes.transactions?.[w]?.buys ?? 0), sells: a.sells + Number(p.attributes.transactions?.[w]?.sells ?? 0) }), { buys: 0, sells: 0 })]));
      const pageBuys = [...html.matchAll(/>([\d,]+) buys</g)].map((m) => Number(m[1].replace(/,/g, "")));
      const pageSells = [...html.matchAll(/>([\d,]+) sells</g)].map((m) => Number(m[1].replace(/,/g, "")));
      const near = (a: number, b: number) => Math.abs(a - b) <= 5 + 0.03 * Math.max(a, b);
      const flowLine = html.includes("No buys or sells in the last 24 hours in its top pools.");
      const flowOk = flowLine ? sums.h24.buys + sums.h24.sells <= 5 : pageBuys.length === 4 && pageSells.length === 4 && [2, 3].every((k) => near(pageBuys[k], sums[["m5", "h1", "h6", "h24"][k]].buys) && near(pageSells[k], sums[["m5", "h1", "h6", "h24"][k]].sells));
      if (!flowOk) wrong.push(`${name}: buy/sell on the page ${pageBuys.join("/")} buys, ${pageSells.join("/")} sells; pools now 6 h ${sums.h6.buys}/${sums.h6.sells}, 24 h ${sums.h24.buys}/${sums.h24.sells}`);
      /* half-life, fitted here again on the same pools' hourly candles; on the page only in the live signals (state A) */
      const vol = own.map((p) => ({ p, v: Number(p.attributes.volume_usd?.h24 ?? 0) })).sort((a, b) => b.v - a.v);
      const total = vol.reduce((a, x) => a + x.v, 0);
      const hp = vol.filter((x, k) => k === 0 || x.v >= 0.05 * total).slice(0, 2);
      const lists = await Promise.all(hp.map(async (x) => ((await cg(`/onchain/networks/solana/pools/${x.p.attributes.address}/ohlcv/hour`, { aggregate: 1, limit: 168, currency: "usd" })).body as { data?: { attributes?: { ohlcv_list?: number[][] } } } | null)?.data?.attributes?.ohlcv_list ?? []));
      const mine = fitHalfLife(lists);
      /* "Thin trading" on the card (14 December 2026) is the fit's "Too little trading" */
      const sig = html.replace(/>Thin trading</, ">Too little trading<").match(/fc-sig-v"[^>]*>(Half-life ([\d.]+) (h|d)|Rising|Too little trading)</);
      const onPage = !sig ? "none" : sig[2] ? Number(sig[2]) * (sig[3] === "d" ? 24 : 1) : sig[1] === "Rising" ? "Volume growing" : sig[1];
      const hlOk = !["ALIVE", "SURVIVOR"].includes(state) ? true : typeof mine === "number" ? typeof onPage === "number" && Math.abs(onPage - mine) <= Math.max(1, 0.1 * mine) : onPage === mine;
      if (!hlOk) wrong.push(`${name}: half-life on the page "${onPage}", fitted here ${typeof mine === "number" ? `${mine.toFixed(1)} h` : mine}`);
      /* holder distribution adds up to ~100% */
      const dist = [...html.matchAll(/>(Top 10|11–20|21–40|Rest) ([\d.]+)%</g)].map((m) => Number(m[2]));
      const distSum = dist.reduce((a, b) => a + b, 0);
      /* CoinGecko gives fewer buckets for a small token (e.g. top 10 and rest only): the parts shown still add up */
      const distOk = dist.length === 0 || Math.abs(distSum - 100) <= 0.5;
      if (!distOk) wrong.push(`${name}: holder distribution adds up to ${distSum.toFixed(2)}% (${dist.length} parts)`);
      const calls = Number(html.match(/read live, (\d+) CoinGecko calls/)?.[1] ?? NaN);
      if (!(calls <= 10)) wrong.push(`${name}: ${calls} CoinGecko calls for one report (target 6–10)`);
      /* layout: every module, in order (a module with no data is one line); the status word once, on the fate card */
      /* searched below the fate card: its live signals name holders and top traders too (alive states, 14 December 2026) */
      const below = Math.max(0, html.indexOf("Details"));
      const at = ORDER.map((h) => { const i = html.slice(below).search(h); return i < 0 ? -1 : below + i; });
      if (at.some((i) => i < 0) || at.some((i, k) => k > 0 && i < at[k - 1])) wrong.push(`${name}: modules missing or out of order (${ORDER.map((h, k) => `${h.source}@${at[k]}`).join(", ")})`);
      if ([...html.matchAll(/data-status="(Alive|Dead|Never alive)"/g)].length !== 1) wrong.push(`${name}: status not shown once on the fate card`);
      /* none in 24 h → "– 24h" in the header */
      if (sums.h24.buys + sums.h24.sells === 0 && !html.includes(">– 24h<")) wrong.push(`${name}: no trade in 24 h but the header shows a 24 h change`);
      /* captions only in the "i"; mint / freeze only as a warning; pool rows link out */
      for (const caption of [">top pools added up<", ">top pools · live<", "held by the largest wallets<", ">Mint: none<", ">Freeze: none<", "hourly · price:"]) if (html.includes(caption)) wrong.push(`${name}: still shows "${caption.replace(/[<>]/g, "")}"`);
      const authority = (x: unknown) => x === "yes";
      if (authority(info?.data?.attributes?.mint_authority) !== html.includes(">Mint authority active<") || authority(info?.data?.attributes?.freeze_authority) !== html.includes(">Freeze authority active<")) wrong.push(`${name}: mint/freeze warning does not match Token Info (${info?.data?.attributes?.mint_authority}/${info?.data?.attributes?.freeze_authority})`);
      /* one pool: a one-line module with one GeckoTerminal link; more: a table, a link per row */
      const onePool = /<b>Pools<\/b>/.test(html);
      const poolRows = onePool ? 1 : (html.match(/<table class="table tk2-pools"[\s\S]*?<\/table>/)?.[0].match(/<tbody>[\s\S]*?<\/tbody>/)?.[0].match(/<tr/g)?.length ?? 0);
      const poolLinks = (html.match(/href="https:\/\/www\.geckoterminal\.com\/solana\/pools\/[1-9A-HJ-NP-Za-km-z]{32,44}" target="_blank"/g) ?? []).length;
      if (poolRows === 0 || poolLinks !== poolRows) wrong.push(`${name}: ${poolRows} pool rows but ${poolLinks} GeckoTerminal links`);
      /* ALL on the chart: one call through /api/token/candles (BONK only) */
      if (name === "BONK" && hp[0]) {
        const res = await fetch(`${base}/api/token/candles?pool=${hp[0].p.attributes.address}`, { headers: { "x-forwarded-for": `10.9.8.${Math.floor(Math.random() * 250)}` } });
        const n = res.ok ? ((await res.json()) as { points: unknown[] }).points.length : 0;
        if (n < 2) wrong.push(`BONK: ALL daily candles: HTTP ${res.status}, ${n} points`);
        else console.log(`  BONK ALL: ${n} daily candles`);
      }
      console.log(`  ${name}: pools ${active ? `active (${active.attributes.name})` : "not active by the bar"}, page "${status}", fate ${state}; launch ${ageKnown ? "known" : "not known"} (${oldestDex}${isGrad ? ", graduated" : ""}), shows "${ageCard}"; half-life page "${onPage}", here ${typeof mine === "number" ? `${mine.toFixed(1)} h` : mine}; 24 h buys/sells page ${pageBuys[3]}/${pageSells[3]}, pools ${sums.h24.buys}/${sums.h24.sells}; holders ${dist.length ? `${distSum.toFixed(2)}%` : "no distribution"}; ${calls} calls${bad || badAge || !flowOk || !hlOk || !distOk ? " → WRONG" : ""}`);
    }
    if (wrong.length) { console.log(`TOKEN REPORT WRONG: ${wrong.join("; ")}`); process.exitCode = 1; }
    /* phone layout (9 December 2026): at 360 and 390 px no page scrolls sideways, in any state (switches, "i" open,
     * drawer open); the drawer locks the page and closes by X, backdrop and Esc. Every page, plus the Token report for
     * BONK and the newest sampled pump.fun token (scripts/pulse/mobile.ts, Playwright with the installed Chrome). */
    console.log("\nPhone layout (360 and 390 px): no sideways scrolling:");
    const { mobileCheck } = await import("./mobile.ts");
    const phone = await mobileCheck(base, [tokens.BONK, ...(fresh ? [fresh.token_address] : [])]);
    if (phone.length) { console.log(`PHONE LAYOUT WRONG: ${phone.length}`); process.exitCode = 1; }
  }
}

/* ---------- lottery wording on the live pages (strict), with --page http://localhost:3001 ---------- */
{
  const argv = process.argv.slice(2);
  const base = argv.includes("--page") ? argv[argv.indexOf("--page") + 1] : null;
  console.log(`\nWording on the pages (lottery: fewer than ${MIN_POINT} tokens, no "1 in N"; best launchpad: named only under the rule):`);
  const html = new Map<string, string>();
  let wrong = 0;
  for (const e of expect) {
    const key = `${e.def ?? "strict"}|${e.path}`;
    if (base && !html.has(key)) html.set(key, await (await fetch(base + e.path, { headers: { cookie: `pulse_def=${e.def ?? "strict"}` } })).text());
    const page = html.get(key);
    const missing = page ? e.must.filter((s) => !page.includes(s)) : [];
    const found = page ? e.mustNot.filter((s) => page.includes(s)) : [];
    if (missing.length || found.length) wrong += 1;
    console.log(`  ${e.path} ${e.what}: expect ${e.must.map((s) => `"${s}"`).join(" + ")}${page ? (missing.length || found.length ? ` → WRONG${missing.length ? ` missing ${missing.join(", ")}` : ""}${found.length ? ` shows ${found.join(", ")}` : ""}` : " → on the page") : " (page not read: pass --page <url>)"}`);
  }
  if (base) console.log(`  ${wrong ? `${wrong} wording problems` : "the pages say exactly this"}`);
}

/* ---------- check by hand: 15 tokens ---------- */
const args = process.argv.slice(2);
let seed = args.includes("--seed") ? Number(args[args.indexOf("--seed") + 1]) : 20261203;
const rand = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(list: T[], k: number) => { const copy = [...list]; const out: T[] = []; while (out.length < k && copy.length) out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]); return out; };
const old = measured.filter((p) => p.launchpad !== "pumpswap" && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 86_400_000);
const judged = old.map((p) => ({ p, s: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, "strict"), d: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, "default") }));
const chosen = [
  ...pick(judged.filter((x) => !x.d.ever), 5).map((x) => ({ ...x, group: "never alive" })),
  ...pick(judged.filter((x) => x.s.ever && !x.s.alive), 5).map((x) => ({ ...x, group: "died (strict)" })),
  /* alive at any age (few tokens a day or older are alive under strict) */
  ...pick(measured.filter((p) => p.launchpad !== "pumpswap").map((p) => ({ p, s: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, "strict"), d: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, "default") })).filter((x) => x.s.alive), 5).map((x) => ({ ...x, group: "alive at last read (strict)" })),
];
const when = (l: Life) => (l.alive ? `alive at ${l.hours.toFixed(1)} h` : l.ever ? `last real trade ${l.hours < 1 ? `${Math.round(l.hours * 60)} min` : `${l.hours.toFixed(1)} h`} after launch` : "never");
console.log(`\nCheck by hand (seed ${args.includes("--seed") ? args[args.indexOf("--seed") + 1] : 20261203}): GeckoTerminal minute chart of the pool; the last real trade should match.`);
console.log("| # | Group | Token | Launchpad | Launched (UTC) | Strict | Loose | Pool on GeckoTerminal |\n|---|---|---|---|---|---|---|---|");
chosen.forEach((x, i) => {
  const extra = (x.p.fetched_pools ?? "").split(",").filter((a) => a && a !== x.p.address);
  const links = [x.p.address, ...extra].map((a, j) => `[${j ? "graduated pool" : "pool"}](https://www.geckoterminal.com/solana/pools/${a})`).join(" · ");
  console.log(`| ${i + 1} | ${x.group} | ${(x.p.name ?? "").split(" / ")[0]} | ${x.p.launchpad} | ${x.p.created_at.slice(0, 16).replace("T", " ")} | ${when(x.s)} | ${when(x.d)} | ${links} |`);
});
