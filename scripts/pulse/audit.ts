import { openDb } from "./db.ts";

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
 *
 * Then it compares with what the pages show (workspace_cache) and prints: page | independent | difference. It also
 * prints 15 sampled tokens (5 never alive, 5 dead, 5 alive, strict) with GeckoTerminal links to check by hand.
 *
 *   npx tsx scripts/pulse/audit.ts [--seed N]
 */
const RULES = { default: { v: 500, t: 10 }, strict: { v: 5_000, t: 25 } } as const;
type Def = keyof typeof RULES;

const db = await openDb();
const pools = await db.all<{ address: string; token_address: string; name: string; launchpad: string; created_at: string; captured_at: string; capture_kind: string; cohort_day: string; sample_pages_total: number | null; sample_page: number | null; migrated_pool: string | null; observed_at: string | null; fetched_pools: string | null; info_status: number | null; gt_score: number | null; top10_pct: number | null; dev_holding_pct: number | null; has_developer: number | null }>(
  `SELECT p.address, p.token_address, p.name, p.launchpad, p.created_at, p.captured_at, p.capture_kind, p.cohort_day, p.sample_pages_total, p.sample_page, p.migrated_pool,
          p.info_status, p.gt_score, p.top10_pct, p.dev_holding_pct, p.has_developer,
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
await db.close();

/* ---------- the rule, written again ---------- */
type Life = { hours: number; alive: boolean; ever: boolean };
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
  if (last >= 0 && last >= observed - 6 * 3_600) return { hours: (observed - created) / 3_600, alive: true, ever: true };
  return { hours: last < 0 ? 0 : Math.max(0, (last - created) / 3_600), alive: false, ever: last >= 0 };
}

/* ---------- weights ---------- */
const measured = pools.filter((p) => p.observed_at);
const windowOf = (p: (typeof pools)[number]) => (p.capture_kind === "daily" ? `daily|${p.captured_at.slice(0, 10)}` : `${p.capture_kind}|${p.cohort_day}`);
/* every stored pool counts for the pages sampled; measured pools stand in for the not yet measured ones */
const groups = new Map<string, { stored: number; measured: number; pages: number; sampled: Set<number> }>();
for (const p of pools) {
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
const SAMPLE_DAILY: Record<string, number> = { "pump-fun": 900, pumpswap: 550, "meteora-dbc": 150, "raydium-launchlab": 150, "bags-fm": 150 };
const weight = (p: (typeof pools)[number]) => {
  const g = groups.get(windowOf(p) + "|" + p.launchpad)!;
  const own = p.sample_pages_total ?? 0;
  /* a daily window: its distinct pages; a backfill or catch-up window: ceil(sample / 20) pages, at most all of them */
  const wanted = p.capture_kind === "backfill" ? SAMPLE_BACKFILL[p.launchpad] ?? 10 : SAMPLE_DAILY[p.launchpad] ?? 100;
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
const add = (label: string, page: number | null | undefined, mine: number | null, unit = "") => rows.push([label, page ?? null, mine, unit]);

for (const def of ["strict", "default"] as Def[]) {
  const launches = measured.filter((p) => p.launchpad !== "pumpswap");
  const items = launches.map((p) => ({ p, w: weight(p), l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
  const sw = items.reduce((s, x) => s + x.w, 0);
  const s = cache.get(`survival:${def}`);
  const point = (h: number) => s?.all.points.find((x: { hours: number }) => x.hours === h)?.survival;
  add(`${def}: ever alive, new launches, weighted (%)`, s?.all.everAlivePct, (items.filter((x) => x.l.ever).reduce((a, x) => a + x.w, 0) / sw) * 100, "%");
  add(`${def}: alive at 1 h (KM, %)`, point(1) * 100, km(items, 1) * 100, "%");
  add(`${def}: alive at 24 h (KM, %)`, point(24) * 100, km(items, 24) * 100, "%");
  const s1 = km(items, 1);
  add(`${def}: alive at 24 h if alive at 1 h (%, Survival headline)`, s?.killZone.all.conditional24h[0].p24GivenX * 100, (km(items, 24) / s1) * 100, "%");
  add(`${def}: (small column) vs launch (×)`, s?.killZone.all.conditional24h[0].times, 1 / s1, "×");
  const ever = items.filter((x) => x.l.ever);
  const med = kmMedian(ever);
  add(`${def}: median lifetime, ever alive (KM, h)`, s?.killZone.all.deathQuartilesAmongAlive[1], med, "h");
  /* the old wording (median among the dead only), for B */
  const dead = ever.filter((x) => !x.l.alive).map((x) => x.l.hours).sort((a, b) => a - b);
  add(`${def}: (info) plain median among dead only (h)`, null, dead.length ? dead[Math.floor(dead.length / 2)] : null, "h");
  add(`${def}: deaths observed, new launches`, s?.killZone.all.deathsObserved, dead.length, "");
  add(`${def}: ever alive, new launches (pools)`, s?.killZone.all.everAlive, ever.length, "");
  /* pump.fun never alive (pools at least 24 h old when read), unweighted */
  const pf = measured.filter((p) => p.launchpad === "pump-fun" && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 86_400_000);
  const never = pf.filter((p) => !life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).ever).length;
  add(`${def}: pump.fun never alive (%)`, s?.neverAlive.find((r: { launchpad: string }) => r.launchpad === "pump-fun")?.pct, (never / pf.length) * 100, "%");
  /* today's sample (Overview): latest daily window, launches, observed >= 1 h */
  const latest = [...new Set(launches.filter((p) => p.capture_kind === "daily").map((p) => p.captured_at.slice(0, 10)))].sort().at(-1);
  const today = items.filter((x) => x.p.capture_kind === "daily" && x.p.captured_at.slice(0, 10) === latest && Date.parse(x.p.observed_at!) - Date.parse(x.p.created_at) >= 3_600_000);
  const o = cache.get(`overview:${def}`)?.cohort;
  add(`${def}: sample today, n (Overview)`, o?.eligible1h, today.length, "");
  add(`${def}: sample today, alive 1 h (pools)`, o?.alive1h, today.filter((x) => x.l.hours > 1).length, "");
  add(`${def}: sample today, alive 1 h weighted (%)`, o?.alive1hPct, (today.filter((x) => x.l.hours > 1).reduce((a, x) => a + x.w, 0) / today.reduce((a, x) => a + x.w, 0)) * 100, "%");
}

/* launches per day: from SQL directly */
{
  const sums = new Map<string, number>();
  for (const [key, g] of groups) {
    const [kind, day, lp] = key.split("|");
    if (lp === "pumpswap") continue;
    sums.set(`${kind}|${day}`, (sums.get(`${kind}|${day}`) ?? 0) + Math.max(g.pages * 20, g.measured));
  }
  const daily = [...sums.entries()].filter(([k]) => k.startsWith("daily|")).sort();
  const latest = daily.at(-1);
  add("launches indexed, latest daily capture (Overview)", cache.get("overview:strict")?.cohort?.launchesPerDay, latest ? latest[1] : null, "");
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
const expect: Array<{ path: string; must: string[]; mustNot: string[]; what: string }> = [];
const big = (v: number) => Math.round(v).toLocaleString("en-US");
function lotterySet(from: number, to: number, keep = (lp: string) => lp !== "pumpswap") {
  const items: Array<{ m: number; w: number }> = [];
  for (const p of measured.filter((x) => keep(x.launchpad))) {
    const t0 = Date.parse(p.created_at) / 1000;
    if (t0 < from || t0 >= to) continue;
    const c = priced.get(p.address);
    if (!c?.length) continue;
    let vol = 0, value = 0;
    for (const [t, v, close] of c) if (t >= t0 + 300 && t < t0 + 900 && v > 0) { vol += v; value += v * close; }
    if (!vol) continue;
    const later = c.filter(([t]) => t >= t0 + 900);
    let peak = 0;
    for (let i = 0; i + 1 < later.length; i++) if (later[i][1] >= 50) peak = Math.max(peak, Math.min(later[i][2], later[i + 1][2]));
    items.push({ m: peak / (value / vol), w: weight(p) });
  }
  return items;
}

{
  const items: Array<{ m: number; w: number }> = [];
  let pricedPools = 0;
  for (const p of measured.filter((x) => x.launchpad !== "pumpswap")) {
    const c = priced.get(p.address);
    if (!c?.length) continue;
    pricedPools += 1;
    const t0 = Date.parse(p.created_at) / 1000;
    let vol = 0, value = 0;
    for (const [t, v, close] of c) if (t >= t0 + 300 && t < t0 + 900 && v > 0) { vol += v; value += v * close; }
    if (!vol) continue;
    const later = c.filter(([t]) => t >= t0 + 900);
    let peak = 0;
    for (let i = 0; i + 1 < later.length; i++) if (later[i][1] >= 50) peak = Math.max(peak, Math.min(later[i][2], later[i + 1][2]));
    items.push({ m: peak / (value / vol), w: weight(p) });
  }
  const page = cache.get("odds:strict")?.lottery?.[0];
  add("lottery: with prices, new launches (pools)", page?.priced, pricedPools, "");
  add("lottery: measured (traded in minutes 5–15)", page?.measured, items.length, "");
  for (const x of [2, 10, 100, 1000]) {
    const s = share(items.map((i) => ({ hit: i.m >= x, w: i.w })));
    const r = page?.reached.find((y: { multiple: number }) => y.multiple === x);
    add(`lottery ${x}×: tokens that got there`, r?.k, s.k, "");
    add(`lottery ${x}×: 1 in N (weighted)`, r?.oneIn ?? null, s.k ? 100 / s.pct : null, "1in");
    add(`lottery ${x}×: best case 1 in N (CI end)`, r?.oneInLow ?? null, s.high ? 100 / s.high : null, "1in");
  }
  /* Odds page (main cards and the "All launches" row), independent of the cache */
  for (const x of [2, 10, 100, 1000]) {
    const s = share(items.map((i) => ({ hit: i.m >= x, w: i.w })));
    const end = big(100 / s.high);
    if (s.k >= MIN_POINT) expect.push({ path: "/odds", what: `${x}×: point estimate`, must: [`1 in ${big(100 / s.pct)}`], mustNot: [] });
    else if (s.k) expect.push({ path: "/odds", what: `${x}×: ${s.k} token(s), no point estimate`, must: [`${s.k} token${s.k > 1 ? "s" : ""} of ${big(items.length)} measured`, `at best about 1 in ${end}`], mustNot: [`1 in ${big(100 / s.pct)}<`, `1 in ${big(100 / s.pct)}"`] });
    else expect.push({ path: "/odds", what: `${x}×: none`, must: [`none of ${big(items.length)}`, `at best 1 in ${end}`], mustNot: [] });
  }
  /* Ladder rows, one launchpad each (unweighted; PumpSwap is its own row): the same wording rule, short form */
  for (const lp of [...new Set(measured.map((p) => p.launchpad))].sort()) {
    const set = lotterySet(-Infinity, Infinity, (x) => x === lp);
    if (!set.length) continue;
    for (const x of [2, 10, 100, 1000]) {
      const s = share(set.map((i) => ({ hit: i.m >= x, w: 1 })));
      const end = big(100 / s.high);
      if (s.k >= MIN_POINT) expect.push({ path: "/odds", what: `ladder ${lp} ${x}×: point estimate`, must: [`1 in ${big(100 / s.pct)}`], mustNot: [] });
      else if (s.k) expect.push({ path: "/odds", what: `ladder ${lp} ${x}×: ${s.k} of ${set.length}, no point estimate`, must: [`${s.k} of ${big(set.length)} measured`, `at best about 1 in ${end}`], mustNot: [`>1 in ${big(100 / s.pct)}<`, `"1 in ${big(100 / s.pct)}"`] });
      else expect.push({ path: "/odds", what: `ladder ${lp} ${x}×: none`, must: [`none of ${big(set.length)}`, `at best 1 in ${end}`], mustNot: [] });
    }
  }
  /* Weekly: the 7 closed UTC days before the day of the latest daily capture (as the Weekly page) */
  {
    const daily = measured.filter((p) => p.capture_kind === "daily" && p.launchpad !== "pumpswap");
    const lastDay = [...new Set(daily.map((p) => p.captured_at.slice(0, 10)))].sort().at(-1);
    if (lastDay) {
      const end = Date.parse(`${lastDay}T00:00:00Z`) / 1000;
      const week = lotterySet(end - 7 * 86_400, end);
      const s = share(week.map((i) => ({ hit: i.m >= 10, w: i.w })));
      add("weekly lottery: measured", cache.get("weekly:strict")?.current?.lottery?.measured, week.length, "");
      add("weekly lottery 10×: tokens that got there", cache.get("weekly:strict")?.current?.lottery?.reached?.[1]?.k, s.k, "");
      if (week.length) {
        if (s.k >= MIN_POINT) expect.push({ path: "/weekly", what: "weekly 10×: point estimate", must: [`Odds: 1 in ${big(100 / s.pct)} new tokens`], mustNot: [] });
        else if (s.k) expect.push({ path: "/weekly", what: `weekly 10×: ${s.k} token(s), no point estimate`, must: [`Odds: ${s.k} token${s.k > 1 ? "s" : ""} of ${week.length} measured new tokens reached 10×`, `at best about 1 in ${big(100 / s.high)}`], mustNot: [`Odds: 1 in `] });
        else expect.push({ path: "/weekly", what: "weekly 10×: none", must: [`Odds: none of ${week.length}`, `at best 1 in ${big(100 / s.high)}`], mustNot: [] });
      }
    }
  }
  add("lottery: effective n of the weights", page?.nEff, share(items.map((i) => ({ hit: false, w: i.w }))).nEff, "n");
  /* the default page shows the same lottery (it does not depend on the definition) */
  add("lottery: default page equals strict page (10× 1 in N)", cache.get("odds:default")?.lottery?.[0]?.reached?.[1]?.oneIn ?? null, page?.reached?.[1]?.oneIn ?? null, "1in");
}

/* ---------- launch traits, written again ----------
 * daily capture only, Token Info read (status 200), at least 24 h old when read; outcome: ever alive by the definition.
 * pump.fun unweighted; all launches (no PumpSwap) weighted by launches. */
{
  const bands: Array<[string, string, (p: (typeof pools)[number]) => boolean]> = [
    ["top10", "Under 30%", (p) => p.top10_pct !== null && Number(p.top10_pct) < 30],
    ["top10", "30–60%", (p) => p.top10_pct !== null && Number(p.top10_pct) >= 30 && Number(p.top10_pct) <= 60],
    ["top10", "Over 60%", (p) => p.top10_pct !== null && Number(p.top10_pct) > 60],
    ["dev", "0%", (p) => Number(p.has_developer) === 1 && p.dev_holding_pct !== null && Number(p.dev_holding_pct) === 0],
    ["dev", "0–5%", (p) => p.dev_holding_pct !== null && Number(p.dev_holding_pct) > 0 && Number(p.dev_holding_pct) <= 5],
    ["dev", "Over 5%", (p) => p.dev_holding_pct !== null && Number(p.dev_holding_pct) > 5],
    ["gt", "Under 40", (p) => p.gt_score !== null && Number(p.gt_score) < 40],
    ["gt", "40–70", (p) => p.gt_score !== null && Number(p.gt_score) >= 40 && Number(p.gt_score) < 70],
    ["gt", "70 or higher", (p) => p.gt_score !== null && Number(p.gt_score) >= 70],
  ];
  for (const def of ["strict", "default"] as Def[]) {
    const odds = cache.get(`odds:${def}`);
    for (const [label, key, filter, weighted] of [["pump.fun", "traits", (lp: string) => lp === "pump-fun", false], ["all launches", "traitsLaunches", (lp: string) => lp !== "pumpswap", true]] as const) {
      const base = measured.filter((p) => filter(p.launchpad) && p.capture_kind === "daily" && Number(p.info_status) === 200 && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 86_400_000);
      const ever = new Map(base.map((p) => [p.address, life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).ever]));
      const shareOf = (g: typeof base) => share(g.map((p) => ({ hit: !!ever.get(p.address), w: weighted ? weight(p) : 1 })));
      const page = odds?.[key];
      add(`${def}: traits ${label}, average ever alive (%)`, page?.overall?.pct, shareOf(base).pct, "%");
      add(`${def}: traits ${label}, n`, page?.eligible, base.length, "");
      /* wording on /odds (strict): a trait where one band holds >= 90 % of the tokens with it read and the others fewer
       * than 30 together is one sentence; GT Score: the two bands with tokens, as counts; never a "× gap" ratio */
      if (def === "strict") {
        const phrase: Record<string, string> = { "Under 30%": "its top 10 holders below 30%", "30–60%": "its top 10 holders at 30–60%", "Over 60%": "its top 10 holders above 60%", "0%": "a developer wallet holding 0%", "0–5%": "a developer wallet holding up to 5%", "Over 5%": "a developer wallet holding over 5%", "Under 40": "a GT Score under 40", "40–70": "a GT Score of 40–70", "70 or higher": "a GT Score of 70 or higher" };
        for (const trait of ["top10", "dev", "gt"]) {
          const counts = bands.filter(([t]) => t === trait).map(([, b, test]) => ({ b, g: base.filter(test) }));
          const known = counts.reduce((s, c) => s + c.g.length, 0);
          const top = counts.reduce((a, c) => (c.g.length > a.g.length ? c : a));
          if (known && top.g.length / known >= 0.9 && known - top.g.length < 30) expect.push({ path: "/odds", what: `traits ${label} ${trait}: one band, one sentence`, must: [`At launch almost every ${label === "pump.fun" ? "pump.fun" : "new"} token has ${phrase[top.b]}, so this trait cannot separate survivors (n=${top.g.length})`], mustNot: [] });
          else expect.push({ path: "/odds", what: `traits ${label} ${trait}: compared by band`, must: [], mustNot: [`token has ${phrase[top.b]}, so this trait cannot`] });
        }
        if (label === "pump.fun") {
          const gt = bands.filter(([t]) => t === "gt").map(([, b, test]) => { const g = base.filter(test); return { b, n: g.length, k: g.filter((p) => ever.get(p.address)).length }; }).filter((x) => x.n).sort((x, y) => y.k / y.n - x.k / x.n);
          if (gt.length >= 2 && gt[0].k) expect.push({ path: "/odds", what: "traits pump.fun: GT Score insight", must: [`${gt[0].k} of ${gt[0].n} pump.fun tokens with ${phrase[gt[0].b]} were ever alive (strict), against ${gt[1].k} of ${gt[1].n} with ${phrase[gt[1].b]}`, "A correlation, not a cause"], mustNot: ["× gap"] });
        }
      }
      for (const [trait, band, test] of bands) {
        const g = base.filter(test);
        const b = page?.traits?.find((t: { id: string }) => t.id === trait)?.bands?.find((x: { label: string }) => x.label === band);
        add(`${def}: traits ${label}, ${trait} ${band} (%)`, g.length ? b?.pct : null, g.length ? shareOf(g).pct : null, "%");
        add(`${def}: traits ${label}, ${trait} ${band} (n)`, b?.n, g.length, "");
      }
    }
  }
}

/* ---------- best launchpad, written again (rule of 4 December 2026) ----------
 * A launchpad is named "best" only with >= 5 tokens behind the share, >= 20 tokens whose state at that hour is known
 * (died earlier, or observed at least that long), and no capture window carrying more than half of the alive tokens'
 * weight; only launchpads that pass are ranked. Also: no launchpad's curve at 1 h may lie above its ever-alive share. */
const RULE = { alive: 5, known: 20, window: 0.5 };
const passes = (b: { alive: number; known: number; top: number | null }) => b.alive >= RULE.alive && b.known >= RULE.known && (b.top === null || b.top <= RULE.window);
const backed = (items: Array<{ alive: boolean; known: boolean; w: number; window: string }>, oneWindow = false) => {
  const a = items.filter((i) => i.alive && i.known);
  const sum = a.reduce((s, i) => s + i.w, 0);
  const by = new Map<string, number>();
  for (const i of a) by.set(i.window, (by.get(i.window) ?? 0) + i.w);
  return { alive: a.length, known: items.filter((i) => i.known).length, top: oneWindow ? null : sum ? Math.max(...by.values()) / sum : 0 };
};
const aliveAt = (l: Life, t: number) => l.ever && (l.hours > t || (l.alive && l.hours >= t));
const knownAt = (l: Life, t: number) => !l.alive || l.hours >= t;
const above: string[] = [];
for (const def of ["strict", "default"] as Def[]) {
  const s = cache.get(`survival:${def}`);
  const lg = cache.get(`league:${def}`);
  const d3: Array<{ lp: string; s72: number; b: ReturnType<typeof backed> }> = [];
  const ever: Array<{ lp: string; pct: number; n: number; b: ReturnType<typeof backed> }> = [];
  for (const lp of [...new Set(measured.map((p) => p.launchpad))].sort()) {
    const items = measured.filter((p) => p.launchpad === lp).map((p) => ({ p, w: weight(p), l: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def) }));
    const curve = s?.curves.find((c: { launchpad: string }) => c.launchpad === lp);
    const pt = (h: number) => curve?.points.find((x: { hours: number }) => x.hours === h);
    const sw = items.reduce((a, x) => a + x.w, 0);
    const everPct = (items.filter((x) => x.l.ever).reduce((a, x) => a + x.w, 0) / sw) * 100;
    const s1 = km(items, 1) * 100;
    add(`${def}: ${lp} ever alive (%, League)`, lg?.rows.find((r: { launchpad: string }) => r.launchpad === lp)?.everAlivePct, everPct, "%");
    add(`${def}: ${lp} alive at 1 h (%, curve)`, pt(1) ? pt(1).survival * 100 : null, s1, "%");
    if (s1 > everPct + 1e-9) above.push(`${def} ${lp} independent: 1 h ${s1.toFixed(2)}% > ever ${everPct.toFixed(2)}%`);
    if (curve && pt(1) && pt(1).survival * 100 > curve.everAlivePct + 1e-9) above.push(`${def} ${lp} page: 1 h ${(pt(1).survival * 100).toFixed(2)}% > ever ${curve.everAlivePct.toFixed(2)}%`);
    if (lp === "pumpswap") continue;
    const b72 = backed(items.map((x) => ({ alive: aliveAt(x.l, 72), known: knownAt(x.l, 72), w: x.w, window: windowOf(x.p) })));
    add(`${def}: ${lp} 3 d, tokens alive`, pt(72)?.backing?.alive, b72.alive, "");
    add(`${def}: ${lp} 3 d, tokens observed`, pt(72)?.backing?.known, b72.known, "");
    add(`${def}: ${lp} 3 d, largest window's weight (%)`, pt(72)?.backing ? pt(72).backing.topWindowShare * 100 : null, b72.top! * 100, "%");
    d3.push({ lp, s72: km(items, 72), b: b72 });
    ever.push({ lp, pct: everPct, n: items.length, b: backed(items.map((x) => ({ alive: x.l.ever, known: true, w: x.w, window: windowOf(x.p) }))) });
  }
  if (def !== "strict") continue;
  /* the sentences the strict pages must say */
  const n3 = d3.filter((x) => passes(x.b)).sort((a, b) => b.s72 - a.s72);
  if (n3.length) expect.push({ path: "/survival", what: `best at 3 d: ${n3[0].lp}`, must: ["after 3 days the best launchpad", `${n3[0].b.alive} tokens alive of ${n3[0].b.known} observed)`], mustNot: [] });
  else if (d3.every((x) => x.s72 === 0)) expect.push({ path: "/survival", what: "best at 3 d: none alive", must: ["after 3 days no sampled token is alive"], mustNot: ["after 3 days the best launchpad"] });
  else expect.push({ path: "/survival", what: "best at 3 d: too few to name", must: ["after 3 days too few tokens are still observed to name a best launchpad"], mustNot: ["after 3 days the best launchpad"] });
  const ne = ever.filter((x) => passes(x.b)).sort((a, b) => b.pct - a.pct);
  if (ne.length) expect.push({ path: "/launchpads", what: `most ever alive: ${ne[0].lp}`, must: [`${ne[0].pct.toFixed(1)}%, ${ne[0].b.alive} of ${big(ne[0].n)}; ranked`], mustNot: [] });
  else expect.push({ path: "/launchpads", what: "most ever alive: too few to name", must: ["too few tokens to name the launchpad"], mustNot: ["has the most new tokens"] });
  /* Highlights: latest daily sample, new launches observed >= 1 h, alive past 1 h; one window by design */
  const latest = [...new Set(measured.filter((p) => p.capture_kind === "daily" && p.launchpad !== "pumpswap").map((p) => p.captured_at.slice(0, 10)))].sort().at(-1);
  const cohort = measured.filter((p) => p.launchpad !== "pumpswap" && p.capture_kind === "daily" && p.captured_at.slice(0, 10) === latest && Date.parse(p.observed_at!) - Date.parse(p.created_at) >= 3_600_000);
  const hl = [...new Set(cohort.map((p) => p.launchpad))].map((lp) => {
    const g = cohort.filter((p) => p.launchpad === lp);
    const k = g.filter((p) => life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).hours > 1).length;
    return { lp, k, n: g.length };
  }).filter((x) => passes({ alive: x.k, known: x.n, top: null })).sort((a, b) => b.k / b.n - a.k / a.n);
  if (hl.length) expect.push({ path: "/highlights", what: `launchpad of the day: ${hl[0].lp}`, must: [`(${hl[0].k} of ${hl[0].n}, 95% CI`], mustNot: [] });
  else expect.push({ path: "/highlights", what: "launchpad of the day: too few to name", must: ["Too few tokens in the latest daily sample to name a launchpad"], mustNot: ["Best 1 h survival"] });
  /* Weekly: the report's week (dates from the page data), plain counts k of n, each token weighing 1 */
  const wk = cache.get("weekly:strict")?.current;
  if (wk) {
    const from = Date.parse(wk.from), to = Date.parse(wk.to);
    const g = measured.filter((p) => p.launchpad !== "pumpswap" && Date.parse(p.created_at) >= from && Date.parse(p.created_at) < to);
    const wb = [...new Set(g.map((p) => p.launchpad))].map((lp) => {
      const x = g.filter((p) => p.launchpad === lp).map((p) => ({ p, ever: life(p.address, Date.parse(p.created_at) / 1000, Date.parse(p.observed_at!) / 1000, def).ever }));
      return { lp, k: x.filter((y) => y.ever).length, n: x.length, b: backed(x.map((y) => ({ alive: y.ever, known: true, w: 1, window: windowOf(y.p) }))) };
    }).filter((x) => passes(x.b)).sort((a, b) => b.k / b.n - a.k / a.n);
    if (wb.length) expect.push({ path: "/weekly", what: `best launchpad of the week: ${wb[0].lp}`, must: [`% ever alive (${wb[0].k} of ${wb[0].n}).`], mustNot: [] });
    else if (g.length) expect.push({ path: "/weekly", what: "best launchpad of the week: too few to name", must: ["Best launchpad: too few tokens this week to name one"], mustNot: [] });
  }
}
console.log(above.length ? `\n1 h above ever alive: ${above.join("; ")}\n` : "\n1 h ≤ ever alive for every launchpad and both definitions (page and independent)\n");
if (above.length) process.exitCode = 1;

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
console.log(`\n${bad ? `${bad} numbers differ` : "all compared numbers match"} (tolerance 0.01 for %, h and ×; 0.1 % for "1 in N" and effective n; 0.5 for counts)`);

/* ---------- lottery wording on the live pages (strict), with --page http://localhost:3001 ---------- */
{
  const argv = process.argv.slice(2);
  const base = argv.includes("--page") ? argv[argv.indexOf("--page") + 1] : null;
  console.log(`\nWording on the pages (lottery: fewer than ${MIN_POINT} tokens, no "1 in N"; best launchpad: named only under the rule):`);
  const html = new Map<string, string>();
  let wrong = 0;
  for (const e of expect) {
    if (base && !html.has(e.path)) html.set(e.path, await (await fetch(base + e.path, { headers: { cookie: "pulse_def=strict" } })).text());
    const page = html.get(e.path);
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
console.log("| # | Group | Token | Launchpad | Launched (UTC) | Strict | Default | Pool on GeckoTerminal |\n|---|---|---|---|---|---|---|---|");
chosen.forEach((x, i) => {
  const extra = (x.p.fetched_pools ?? "").split(",").filter((a) => a && a !== x.p.address);
  const links = [x.p.address, ...extra].map((a, j) => `[${j ? "graduated pool" : "pool"}](https://www.geckoterminal.com/solana/pools/${a})`).join(" · ");
  console.log(`| ${i + 1} | ${x.group} | ${(x.p.name ?? "").split(" / ")[0]} | ${x.p.launchpad} | ${x.p.created_at.slice(0, 16).replace("T", " ")} | ${when(x.s)} | ${when(x.d)} | ${links} |`);
});
