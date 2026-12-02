import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { openDb, type Store } from "./db.ts";
import { DEFINITIONS, type Definition } from "./definitions.ts";
import { wilson } from "./insights.ts";
import { lifetime, poolsWithMinutes, type Lifetime } from "./lifetimes.ts";
import { kaplanMeier } from "./survival.ts";

/**
 * Solana Pulse workspace: the numbers behind the planned pages, on the data stored so far, for both definitions and
 * always with the sample size.
 *
 *   1 funnel       launched → ever traded → alive 1 h → alive 24 h → graduated → alive 7 d, by launchpad
 *   2 kill zone    when tokens die: distribution of the time of death, and how much surviving the first hours helps
 *   4 heatmap      alive by launch hour (UTC) × weekday: is the sample big enough, or only by hour
 *   5 degen index  the components per day, as a first look
 *   6 themes       can symbols be sorted into themes, and how much stays unsorted
 *   3 lottery      share of tokens reaching 2x/10x/100x/1000x of a fair baseline price (minutes with prices only:
 *                  stored from 2 December 2026)
 *
 *   npx tsx scripts/pulse/workspace.ts        prints everything; also out/workspace.json
 */

export type Pool = Awaited<ReturnType<typeof poolsWithMinutes>>[number] & {
  name: string; cohort_day: string; capture_kind: string; sample_pages_total: number | null; window_key: string;
  info_status: number | null; gt_score: number | null; top10_pct: number | null; dev_holding_pct: number | null; has_developer: number | null;
};

export const LAUNCHPADS = ["pump-fun", "pumpswap", "meteora-dbc", "bags-fm", "raydium-launchlab", "letsbonk-fun", "moonit"];

export async function load(db: Store): Promise<Pool[]> {
  const base = await poolsWithMinutes(db);
  const extra = new Map(
    (await db.all<{ address: string; name: string; cohort_day: string; capture_kind: string; sample_pages_total: number | null; captured_at: string; info_status: number | null; gt_score: number | null; top10_pct: number | null; dev_holding_pct: number | null; has_developer: number | null }>(
      "SELECT address, name, cohort_day, capture_kind, sample_pages_total, captured_at, info_status, gt_score, top10_pct, dev_holding_pct, has_developer FROM pools"
    )).map((row) => [row.address, row])
  );
  return base.map((pool) => {
    const e = extra.get(pool.address)!;
    /* The 24 h window a pool was sampled from: same capture run (captured within an hour) and same page total. */
    return { ...pool, ...e, window_key: `${e.capture_kind}|${e.cohort_day}|${e.sample_pages_total}` };
  });
}

/** Pools launched per day on a launchpad, from the sampled windows' page counts (20 pools a page), daily captures only. */
export function launchesPerDay(pools: Pool[], launchpad: string) {
  const windows = new Map<string, number>();
  for (const pool of pools) if (pool.launchpad === launchpad && pool.capture_kind === "daily" && pool.sample_pages_total) windows.set(pool.window_key, pool.sample_pages_total * 20);
  const values = [...windows.values()];
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const ci = (k: number, n: number) => {
  const w = wilson(k, n);
  return n ? `${w.pct.toFixed(1)}% [${w.low.toFixed(1)}–${w.high.toFixed(1)}] n=${n}` : "-";
};

/* ---------- 1 funnel ---------- */
export function funnel(pools: Pool[], definition: Definition) {
  return LAUNCHPADS.map((launchpad) => {
    const group = pools.filter((p) => p.launchpad === launchpad);
    const lives = group.map((p) => lifetime(p.minutes, p.createdAt, p.observedAt, definition));
    const [s1, s24, s168] = kaplanMeier(lives, [1, 24, 168]);
    const traded = group.filter((p) => p.minutes.length > 0).length;
    const statusKnown = group.filter((p) => Number(p.status_age_hours ?? 0) >= 24);
    const graduated = statusKnown.filter((p) => p.curve_completed === 1 || (p.migrated_pool && p.migrated_pool !== p.address)).length;
    return {
      launchpad, definition: definition.name, sampled: group.length, launchesPerDay: launchesPerDay(pools, launchpad),
      everTraded: { k: traded, n: group.length },
      everAlive: { k: lives.filter((l) => l.everAlive).length, n: group.length },
      alive1h: s1, alive24h: s24, alive7d: s168,
      graduated: launchpad === "pumpswap" ? null : { k: graduated, n: statusKnown.length },
    };
  });
}

/* ---------- 2 kill zone ---------- */
const BINS: Array<[number, number, string]> = [[0, 5 / 60, "< 5 min"], [5 / 60, 0.25, "5–15 min"], [0.25, 1, "15–60 min"], [1, 3, "1–3 h"], [3, 6, "3–6 h"], [6, 12, "6–12 h"], [12, 24, "12–24 h"], [24, 72, "1–3 d"], [72, 168, "3–7 d"], [168, Infinity, "> 7 d"]];

function quantileKM(lives: Lifetime[], q: number) {
  const deaths = [...new Set(lives.filter((l) => !l.censored).map((l) => l.hours))].sort((a, b) => a - b);
  for (const point of kaplanMeier(lives, deaths)) if (point.survival <= 1 - q) return point.hours;
  return null;
}

export function killZone(pools: Pool[], definition: Definition, launchpads: string[]) {
  const group = pools.filter((p) => launchpads.includes(p.launchpad));
  const lives = group.map((p) => lifetime(p.minutes, p.createdAt, p.observedAt, definition));
  const alive = lives.filter((l) => l.everAlive);
  const deaths = alive.filter((l) => !l.censored);
  /* Last trade of any size (raw activity end), censored if the pool traded in the 24 h before it was read. */
  const lastTrade: Lifetime[] = group.map((p) => {
    const last = p.minutes.reduce((m, x) => Math.max(m, x.t), -Infinity);
    if (!Number.isFinite(last)) return { hours: 0, censored: false, everAlive: false };
    const censored = last > p.observedAt - 86_400;
    return { hours: censored ? (p.observedAt - p.createdAt) / 3600 : Math.max(0, (last + 60 - p.createdAt) / 3600), censored, everAlive: true };
  });
  const at = [1, 3, 6, 12, 24];
  const km = kaplanMeier(lives, at);
  const s = (h: number) => km.find((p) => p.hours === h)!;
  return {
    definition: definition.name, launchpads, pools: group.length, everAlive: alive.length, deathsObserved: deaths.length, censoredAlive: alive.length - deaths.length,
    deathQuartilesAmongAlive: [0.25, 0.5, 0.75].map((q) => quantileKM(alive, q)),
    lastAnyTradeQuartiles: [0.25, 0.5, 0.75].map((q) => quantileKM(lastTrade, q)),
    histogram: BINS.map(([lo, hi, label]) => ({ label, k: deaths.filter((l) => l.hours >= lo && l.hours < hi).length })),
    /* P(alive at 24 h | alive at X) against P(alive at 24 h) from launch: "Y times the odds". */
    conditional24h: [1, 3, 6, 12].map((x) => ({
      x, survivalAtX: s(x).survival, atRiskAtX: s(x).atRisk,
      p24GivenX: s(x).survival > 0 ? s(24).survival / s(x).survival : NaN,
      times: s(24).survival > 0 && s(x).survival > 0 ? s(24).survival / s(x).survival / s(24).survival : NaN,
    })),
    p24: s(24).survival, atRisk24: s(24).atRisk,
  };
}

/* ---------- 4 heatmap ---------- */
export function heatmap(pools: Pool[], definition: Definition, launchpads: string[]) {
  const group = pools.filter((p) => launchpads.includes(p.launchpad));
  const cells = new Map<string, { n: number; alive1h: number; ever: number; n24: number; alive24: number }>();
  const dates = new Map<number, Set<string>>();
  for (const p of group) {
    const created = new Date(p.createdAt * 1000);
    const hour = created.getUTCHours();
    const weekday = (created.getUTCDay() + 6) % 7; // 0 = Monday
    if (!dates.has(weekday)) dates.set(weekday, new Set());
    dates.get(weekday)!.add(created.toISOString().slice(0, 10));
    const life = lifetime(p.minutes, p.createdAt, p.observedAt, definition);
    for (const key of [`h${hour}`, `w${weekday}`, `c${weekday}:${hour}`, `b${Math.floor(hour / 4)}`]) {
      const cell = cells.get(key) ?? { n: 0, alive1h: 0, ever: 0, n24: 0, alive24: 0 };
      cell.n += 1;
      if (life.hours > 1) cell.alive1h += 1;
      if (life.everAlive) cell.ever += 1;
      if (p.observedAt - p.createdAt >= 86_400) {
        cell.n24 += 1;
        if (life.hours > 24) cell.alive24 += 1;
      }
      cells.set(key, cell);
    }
  }
  const sizes = [...cells.entries()].filter(([k]) => k.startsWith("c")).map(([, c]) => c.n).sort((a, b) => a - b);
  return {
    definition: definition.name, launchpads, pools: group.length,
    datesPerWeekday: Object.fromEntries([...dates.entries()].sort((a, b) => a[0] - b[0]).map(([w, set]) => [["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][w], set.size])),
    cellSize: { filled: sizes.length, of: 168, min: sizes[0] ?? 0, median: sizes[Math.floor(sizes.length / 2)] ?? 0, max: sizes.at(-1) ?? 0 },
    byHour: Array.from({ length: 24 }, (_, h) => ({ hour: h, ...cells.get(`h${h}`) })),
    byBlock: Array.from({ length: 6 }, (_, b) => ({ block: `${b * 4}–${b * 4 + 4} UTC`, ...cells.get(`b${b}`) })),
    byWeekday: Array.from({ length: 7 }, (_, w) => ({ weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][w], ...cells.get(`w${w}`) })),
  };
}

/** Chi-square test of "alive share is the same in every group" (k of n per group); p-value by Wilson–Hilferty. */
export function chiSquare(groups: Array<{ k: number; n: number }>) {
  const used = groups.filter((g) => g.n > 0);
  const K = used.reduce((s, g) => s + g.k, 0);
  const N = used.reduce((s, g) => s + g.n, 0);
  const p = K / N;
  let chi = 0;
  for (const g of used) {
    const e1 = g.n * p;
    const e0 = g.n * (1 - p);
    if (e1 > 0) chi += (g.k - e1) ** 2 / e1;
    if (e0 > 0) chi += (g.n - g.k - e0) ** 2 / e0;
  }
  const df = used.length - 1;
  const z = (Math.cbrt(chi / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
  const pValue = 0.5 * (1 - erf(z / Math.SQRT2));
  return { chi: chi, df, pValue, minExpected: Math.min(...used.map((g) => g.n * p)) };
}
function erf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/* ---------- 5 degen index components ---------- */
export function degenComponents(pools: Pool[], definition: Definition) {
  /* Per sampled 24 h window (daily captures and backfill days), weighted by launches: each pool stands for
   * launches/sampled pools of its launchpad that window. */
  const windows = new Map<string, Pool[]>();
  for (const p of pools) {
    const key = `${p.capture_kind}|${p.cohort_day}`;
    if (!windows.has(key)) windows.set(key, []);
    windows.get(key)!.push(p);
  }
  return [...windows.entries()].sort((a, b) => (a[0].split("|")[1] < b[0].split("|")[1] ? -1 : 1)).map(([key, group]) => {
    let launches = 0, alive24w = 0, eligible24w = 0, volume24 = 0, gradW = 0, gradEligibleW = 0;
    const byLaunchpad = new Map<string, Pool[]>();
    for (const p of group) {
      if (!byLaunchpad.has(p.launchpad)) byLaunchpad.set(p.launchpad, []);
      byLaunchpad.get(p.launchpad)!.push(p);
    }
    for (const [launchpad, list] of byLaunchpad) {
      const pages = Math.max(...list.map((p) => p.sample_pages_total ?? 0));
      const total = Math.max(pages * 20, list.length);
      const w = total / list.length;
      launches += total;
      for (const p of list) {
        const life = lifetime(p.minutes, p.createdAt, p.observedAt, definition);
        volume24 += w * p.minutes.filter((m) => m.t < p.createdAt + 86_400).reduce((s, m) => s + m.volume, 0);
        if (p.observedAt - p.createdAt >= 86_400) {
          eligible24w += w;
          if (life.hours > 24) alive24w += w;
        }
        if (launchpad !== "pumpswap" && Number(p.status_age_hours ?? 0) >= 24) {
          gradEligibleW += w;
          if (p.curve_completed === 1 || (p.migrated_pool && p.migrated_pool !== p.address)) gradW += w;
        }
      }
    }
    return {
      window: key, sampled: group.length, launches: Math.round(launches),
      alive24hShare: eligible24w ? alive24w / eligible24w : null,
      graduationShare: gradEligibleW ? gradW / gradEligibleW : null,
      volumeFirst24hUsd: Math.round(volume24),
    };
  });
}

/* ---------- 3 lottery ---------- */
/** Baseline price: volume-weighted close of the minutes 5–15 after launch (the first minutes belong to snipers and
 * the launch bundle). Peak: the highest price that held for two consecutive traded minutes (the lower close of the
 * pair), the first with at least LOTTERY.minMinuteUsd of volume. A single-minute spike, as when a pool is drained
 * (prices 1,000–35,000× for one minute and straight back, 2 December 2026), is not a price anyone could sell at.
 * Pools without a priced minute in the baseline window are left out (counted). */
export const LOTTERY = { baselineFromMin: 5, baselineToMin: 15, minMinuteUsd: 50, multiples: [2, 10, 100, 1000] };

export function lottery(pools: Pool[], launchpads: string[], baselineFromMin = LOTTERY.baselineFromMin, baselineToMin = LOTTERY.baselineToMin) {
  const group = pools.filter((p) => launchpads.includes(p.launchpad));
  const priced = group.filter((p) => p.minutes.some((m) => m.close != null));
  const multiples: number[] = [];
  let noBaseline = 0;
  for (const p of priced) {
    const from = p.createdAt + baselineFromMin * 60;
    const to = p.createdAt + baselineToMin * 60;
    const window = p.minutes.filter((m) => m.t >= from && m.t < to && m.close != null && m.volume > 0);
    const volume = window.reduce((s, m) => s + m.volume, 0);
    if (!volume) {
      noBaseline += 1;
      continue;
    }
    const baseline = window.reduce((s, m) => s + m.close! * m.volume, 0) / volume;
    const later = p.minutes.filter((m) => m.t >= to && m.close != null).sort((a, b) => a.t - b.t);
    let peak = 0;
    for (let i = 0; i + 1 < later.length; i++) {
      if (later[i].volume >= LOTTERY.minMinuteUsd) peak = Math.max(peak, Math.min(later[i].close!, later[i + 1].close!));
    }
    multiples.push(peak / baseline);
  }
  return {
    launchpads, pools: group.length, priced: priced.length, noBaseline, measured: multiples.length, baselineFromMin, baselineToMin,
    reached: LOTTERY.multiples.map((x) => {
      const k = multiples.filter((m) => m >= x).length;
      const w = wilson(k, multiples.length);
      /* "1 in N": N = 1/p; the interval is the inverse of the share's interval. */
      return { multiple: x, k, n: multiples.length, oneIn: k ? multiples.length / k : null, oneInLow: w.high ? 100 / w.high : null, oneInHigh: w.low ? 100 / w.low : null };
    }),
  };
}

/* ---------- 6 themes ---------- */
export const THEMES: Record<string, RegExp> = {
  cats: /\b(cat|cats|kitty|kitten|meow|neko|popcat|mew|nyan|purr)\b|cat$|^cat/i,
  dogs: /\b(dog|dogs|doge|inu|shib|shiba|pup|puppy|woof|bonk|wif|corgi|pitbull|doggo|husky)\b|inu$|dog$/i,
  frogs: /\b(frog|pepe|toad|ribbit|kek|froggy)\b|pepe/i,
  ai: /\b(ai|agent|agents|gpt|bot|llm|neural|robot|agi|claude|grok|openai|deepseek|gemini|jensen|nvidia|gpu)\b|ai$|^ai/i,
  politics: /\b(trump|maga|biden|elon|musk|vance|obama|kamala|melania|barron|president|vote|election|potus|putin|xi)\b/i,
  animals_other: /\b(monkey|ape|apes|bear|bull|goat|penguin|panda|duck|fish|whale|hamster|rat|mouse|bird|owl|fox|wolf|lion|tiger|horse|pig|cow|chicken|bunny|rabbit|beary|moo)\b/i,
  money: /\b(rich|money|cash|gold|usd|dollar|million|billion|moon|pump|lambo|wealth|bank|coin|token|gem|100x|1000x)\b|rich$/i,
  internet: /\b(npc|chad|wojak|based|meme|lol|lmao|wtf|bro|sigma|rizz|gigachad|cope|degen|4chan|jeet|ser|gm|gn)\b/i,
};

export function themes(pools: Pool[], definition: Definition) {
  const symbolOf = (name: string) => (name ?? "").split(" / ")[0].trim();
  const rows = pools.map((p) => {
    const symbol = symbolOf(p.name);
    const matched = Object.entries(THEMES).filter(([, re]) => re.test(symbol)).map(([theme]) => theme);
    return { symbol, matched, life: lifetime(p.minutes, p.createdAt, p.observedAt, definition) };
  });
  const nonLatin = rows.filter((r) => /[^\x00-\x7F]/.test(r.symbol) && !/[A-Za-z]/.test(r.symbol)).length;
  return {
    pools: rows.length,
    unmatched: rows.filter((r) => !r.matched.length).length,
    multiple: rows.filter((r) => r.matched.length > 1).length,
    nonLatinOnly: nonLatin,
    byTheme: Object.keys(THEMES).map((theme) => {
      const group = rows.filter((r) => r.matched.includes(theme));
      return { theme, n: group.length, everAlive: group.filter((r) => r.life.everAlive).length, examples: group.slice(0, 12).map((r) => r.symbol) };
    }),
    unmatchedExamples: rows.filter((r) => !r.matched.length).slice(0, 40).map((r) => r.symbol),
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/workspace.ts")) {
  const db = await openDb();
  const pools = await load(db);
  await db.close();
  const defs = Object.values(DEFINITIONS);
  const result = {
    computedAt: new Date().toISOString(),
    pools: pools.length,
    funnel: defs.flatMap((d) => funnel(pools, d)),
    killZone: defs.flatMap((d) => [killZone(pools, d, LAUNCHPADS), killZone(pools, d, ["pump-fun"]), killZone(pools, d, ["pumpswap"])]),
    heatmap: defs.flatMap((d) => [heatmap(pools, d, LAUNCHPADS), heatmap(pools, d, ["pump-fun"])]),
    degen: defs.map((d) => ({ definition: d.name, windows: degenComponents(pools, d) })),
    themes: themes(pools, DEFINITIONS.default),
    lottery: [LAUNCHPADS, ["pump-fun"], ["pumpswap"]].map((l) => lottery(pools, l)),
  };
  const out = resolve(import.meta.dirname, "../../out");
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, "workspace.json"), JSON.stringify(result, null, 2));

  const h = (x: number | null) => (x === null ? "-" : x < 1 ? `${Math.round(x * 60)} min` : x < 48 ? `${x.toFixed(1)} h` : `${(x / 24).toFixed(1)} d`);
  const km = (p: { survival: number; atRisk: number }) => (p.atRisk === 0 && p.survival > 0 ? "- /0" : `${pct(p.survival)} /${p.atRisk}`);
  console.log(`pools: ${pools.length}\n\n1 FUNNEL (KM survival with pools still at risk; graduation among pools whose status was read at ≥ 24 h)`);
  for (const d of defs) {
    console.log(`  ${d.name}`);
    for (const f of result.funnel.filter((x) => x.definition === d.name)) {
      console.log(`    ${f.launchpad.padEnd(18)} launches/day ${f.launchesPerDay ? Math.round(f.launchesPerDay).toLocaleString("en-US").padStart(6) : "     -"}  sampled ${String(f.sampled).padStart(4)}  traded ${pct(f.everTraded.k / f.everTraded.n).padStart(6)}  ever alive ${pct(f.everAlive.k / f.everAlive.n).padStart(6)}  1h ${km(f.alive1h).padStart(11)}  24h ${km(f.alive24h).padStart(10)}  grad ${f.graduated ? ci(f.graduated.k, f.graduated.n) : "n/a (graduated already)"}  7d ${km(f.alive7d)}`);
    }
  }
  console.log("\n2 KILL ZONE");
  for (const k of result.killZone) {
    console.log(`  ${k.definition} ${k.launchpads.length > 1 ? "all" : k.launchpads[0]}: pools ${k.pools}, ever alive ${k.everAlive} (deaths seen ${k.deathsObserved}, still alive ${k.censoredAlive})`);
    console.log(`    death among ever-alive: Q1 ${h(k.deathQuartilesAmongAlive[0])}, median ${h(k.deathQuartilesAmongAlive[1])}, Q3 ${h(k.deathQuartilesAmongAlive[2])};  last trade of any size: Q1 ${h(k.lastAnyTradeQuartiles[0])}, median ${h(k.lastAnyTradeQuartiles[1])}, Q3 ${h(k.lastAnyTradeQuartiles[2])}`);
    console.log(`    deaths by age: ${k.histogram.map((b) => `${b.label} ${b.k}`).join(", ")}`);
    console.log(`    P(alive 24 h) from launch ${pct(k.p24)} /${k.atRisk24}; ${k.conditional24h.map((c) => `if alive at ${c.x} h (${pct(c.survivalAtX)} /${c.atRiskAtX}): ${pct(c.p24GivenX)} = ${c.times.toFixed(1)}×`).join("; ")}`);
  }
  console.log("\n4 HEATMAP (launch time UTC)");
  for (const m of result.heatmap) {
    console.log(`  ${m.definition} ${m.launchpads.length > 1 ? "all" : m.launchpads[0]}: pools ${m.pools}; dates per weekday ${JSON.stringify(m.datesPerWeekday)}; weekday×hour cells filled ${m.cellSize.filled}/168, n per cell min ${m.cellSize.min} median ${m.cellSize.median} max ${m.cellSize.max}`);
    const test = chiSquare(m.byHour.map((x) => ({ k: x.ever ?? 0, n: x.n ?? 0 })));
    const testBlock = chiSquare(m.byBlock.map((x) => ({ k: x.ever ?? 0, n: x.n ?? 0 })));
    console.log(`    ever alive by hour: χ² ${test.chi.toFixed(1)} df ${test.df} p ${test.pValue.toFixed(3)} (min expected ${test.minExpected.toFixed(1)}); by 4 h block: χ² ${testBlock.chi.toFixed(1)} df ${testBlock.df} p ${testBlock.pValue.toFixed(3)}`);
    console.log(`    by 4 h block: ${m.byBlock.map((b) => `${b.block}: ever ${ci(b.ever ?? 0, b.n ?? 0)}, 24h ${ci(b.alive24 ?? 0, b.n24 ?? 0)}`).join(" | ")}`);
    if (m.launchpads.length > 1) console.log(`    by hour (ever alive, n): ${m.byHour.map((x) => `${x.hour}h ${x.n ? pct((x.ever ?? 0) / x.n) : "-"}/${x.n ?? 0}`).join(" ")}`);
  }
  console.log("\n5 DEGEN INDEX components per sampled window (weighted by launches)");
  for (const g of result.degen) {
    console.log(`  ${g.definition}`);
    for (const w of g.windows) console.log(`    ${w.window.padEnd(20)} sampled ${String(w.sampled).padStart(4)}  launches ${w.launches.toLocaleString("en-US").padStart(7)}  alive 24h ${w.alive24hShare === null ? "   -" : pct(w.alive24hShare).padStart(6)}  graduated ${w.graduationShare === null ? "   -" : pct(w.graduationShare).padStart(6)}  volume first 24h ${w.volumeFirst24hUsd.toLocaleString("en-US")} $`);
  }
  console.log("\n3 LOTTERY (baseline: volume-weighted price of minutes 5–15; peak: best later minute close with ≥ 50 $ volume)");
  for (const l of result.lottery) {
    console.log(`  ${l.launchpads.length > 1 ? "all" : l.launchpads[0]}: pools ${l.pools}, with prices ${l.priced}, no trade in minutes 5–15 ${l.noBaseline}, measured ${l.measured}`);
    if (l.measured) console.log(`    ${l.reached.map((r) => `${r.multiple}x: ${r.k}/${r.n} = 1 in ${r.oneIn ? r.oneIn.toFixed(0) : "> " + r.n} [${r.oneInLow?.toFixed(0) ?? "-"}–${r.oneInHigh?.toFixed(0) ?? "∞"}]`).join("; ")}`);
  }
  const t = result.themes;
  console.log(`\n6 THEMES (from the symbol in the pool name): ${t.pools} pools, unmatched ${t.unmatched} (${pct(t.unmatched / t.pools)}), more than one theme ${t.multiple}, non-Latin only ${t.nonLatinOnly}`);
  for (const theme of t.byTheme) console.log(`    ${theme.theme.padEnd(14)} n ${String(theme.n).padStart(4)}  ever alive ${theme.n ? pct(theme.everAlive / theme.n) : "-"}  e.g. ${theme.examples.join(", ")}`);
  console.log(`    unmatched e.g. ${t.unmatchedExamples.join(", ")}`);
}
