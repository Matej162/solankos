import { openDb } from "./db.ts";

/**
 * Independent re-check of the headline numbers (3 December 2026). Everything is recomputed here from the raw tables
 * with plain SQL and loops: no lib/core, no weights.ts, no workspace.ts. Only the rules are shared, written out again
 * from docs/data-audit.md:
 *
 *   alive at a traded minute   in the 24 h up to it: volume >= V and traded minutes >= T, and in the hour up to it
 *                              volume >= V/24
 *   last real trade            the last such minute (+ 60 s); still alive (censored) if within 6 h of the last read
 *   weight                     launches indexed (pages × 20) / sampled pools, per launchpad and capture window
 *                              (daily: UTC day of capture; backfill: creation day); PumpSwap left out of launches
 *
 * Then it compares with what the pages show (workspace_cache) and prints: page | independent | difference. It also
 * prints 15 sampled tokens (5 never alive, 5 dead, 5 alive, strict) with GeckoTerminal links to check by hand.
 *
 *   npx tsx scripts/pulse/audit.ts [--seed N]
 */
const RULES = { default: { v: 500, t: 10 }, strict: { v: 5_000, t: 25 } } as const;
type Def = keyof typeof RULES;

const db = await openDb();
const pools = await db.all<{ address: string; token_address: string; name: string; launchpad: string; created_at: string; captured_at: string; capture_kind: string; cohort_day: string; sample_pages_total: number | null; migrated_pool: string | null; observed_at: string | null; fetched_pools: string | null }>(
  `SELECT p.address, p.token_address, p.name, p.launchpad, p.created_at, p.captured_at, p.capture_kind, p.cohort_day, p.sample_pages_total, p.migrated_pool,
          f.observed_at, f.pools AS fetched_pools
     FROM pools p LEFT JOIN lifetime_fetch f ON f.address = p.address`
);
const candles = new Map<string, Array<[number, number]>>();
for (const r of await db.all<{ address: string; t: number; volume: number }>("SELECT address, t, volume FROM ohlcv_minutes ORDER BY address, t")) {
  const list = candles.get(r.address) ?? [];
  list.push([Number(r.t), Number(r.volume)]);
  candles.set(r.address, list);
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
const groups = new Map<string, { n: number; pages: number }>();
for (const p of measured) {
  const g = groups.get(windowOf(p) + "|" + p.launchpad) ?? { n: 0, pages: 0 };
  g.n += 1;
  g.pages = Math.max(g.pages, p.sample_pages_total ?? 0);
  groups.set(windowOf(p) + "|" + p.launchpad, g);
}
const weight = (p: (typeof pools)[number]) => { const g = groups.get(windowOf(p) + "|" + p.launchpad)!; return Math.max(g.pages * 20, g.n) / g.n; };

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
  add(`${def}: first-hour multiplier (×)`, s?.killZone.all.conditional24h[0].times, 1 / s1, "×");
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
    sums.set(`${kind}|${day}`, (sums.get(`${kind}|${day}`) ?? 0) + Math.max(g.pages * 20, g.n));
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

const fmt = (v: number | null, unit: string) => (v === null || !Number.isFinite(v) ? "–" : unit === "%" ? `${v.toFixed(2)}%` : unit === "×" ? `${v.toFixed(2)}×` : unit === "h" ? `${v.toFixed(2)} h` : Math.round(v).toLocaleString("en-US"));
console.log("| Number | Page | Independent | Difference |\n|---|---:|---:|---:|");
let bad = 0;
for (const [label, page, mine, unit] of rows) {
  const diff = page === null || mine === null ? null : mine - page;
  const off = diff !== null && Math.abs(diff) > (unit === "%" ? 0.01 : unit === "h" ? 0.01 : unit === "×" ? 0.01 : 0.5);
  if (off) bad += 1;
  console.log(`| ${label} | ${fmt(page, unit)} | ${fmt(mine, unit)} | ${diff === null ? "–" : `${off ? "**" : ""}${unit === "" ? Math.round(diff) : diff.toFixed(3)}${off ? "**" : ""}`} |`);
}
console.log(`\n${bad ? `${bad} numbers differ` : "all compared numbers match"} (tolerance 0.01 for %, h and ×; 0.5 for counts)`);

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
