import { callCount, cg } from "../cg.ts";
import { meter } from "./budget.ts";
import { finishRun, openDb, startRun } from "./db.ts";
import { updateAll } from "./store.ts";

/**
 * One-off reconstruction of the Solana meme coin market cap for the past year (CoinGecko keeps no category history):
 * the sum of the daily market caps (/coins/{id}/market_chart, 365 days) of today's top N meme coins by market cap.
 * About N + 1 calls.
 *
 * Biased low, and more so further back: coins that were big then and have died since are not in today's top N, and
 * coins younger than the window add nothing before their listing. Stored in market_snapshots under its own key with
 * reconstructed = 1, never mixed with the measured daily snapshot, and always labelled in the app.
 *
 *   npx tsx scripts/pulse/meme-history.ts [--top 50] [--days 365]
 */
const args = process.argv.slice(2);
const option = (name: string, fallback: number) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const TOP = option("--top", 50);
const DAYS = option("--days", 365);
const KEY = `reconstructed:solana-meme-coins:market_cap_top${TOP}`;

const db = await openDb();
const left = await meter(db, 0);
const runId = await startRun(db, "meme-history");
const takenAt = new Date().toISOString();

const markets = await cg("/coins/markets", { vs_currency: "usd", category: "solana-meme-coins", order: "market_cap_desc", per_page: TOP, page: 1 });
if (markets.status !== 200) throw new Error(`coins/markets ${markets.status}`);
const coins = (markets.body as Array<{ id: string; symbol: string; market_cap: number | null }>).filter((c) => c.market_cap);
const categories = await db.get<{ value: number }>("SELECT value FROM market_snapshots WHERE key = 'category:solana-meme-coins:market_cap' AND reconstructed = 0 ORDER BY day DESC LIMIT 1");
const coverage = categories ? coins.reduce((s, c) => s + (c.market_cap ?? 0), 0) / categories.value : null;

/* day → { sum, coins with a value that day } */
const byDay = new Map<string, { sum: number; coins: number }>();
const failed: string[] = [];
for (const coin of coins) {
  const result = await cg(`/coins/${coin.id}/market_chart`, { vs_currency: "usd", days: DAYS, interval: "daily" });
  if (result.status !== 200) {
    failed.push(`${coin.id} ${result.status}`);
    continue;
  }
  /* Daily points are at 00:00 UTC; the last point is "now" and is left out (the day is not over). */
  for (const [t, cap] of ((result.body as { market_caps?: number[][] }).market_caps ?? [])) {
    if (t % 86_400_000 !== 0 || !cap) continue;
    const day = new Date(t).toISOString().slice(0, 10);
    const entry = byDay.get(day) ?? { sum: 0, coins: 0 };
    entry.sum += cap;
    entry.coins += 1;
    byDay.set(day, entry);
  }
}

const COLUMNS = ["day", "key", "value", "source", "taken_at", "reconstructed"];
const source = `reconstruction: sum of today's top ${coins.length} Solana meme coins (${takenAt.slice(0, 10)}), coverage today ${coverage ? `${(coverage * 100).toFixed(1)}%` : "?"}`;
const rows = [...byDay].flatMap(([day, e]) => [
  [day, KEY, e.sum, source, takenAt, 1],
  [day, `${KEY}:coins`, e.coins, source, takenAt, 1],
]);
await db.insertMany("market_snapshots", COLUMNS, rows, updateAll(COLUMNS, ["day", "key"]));
await finishRun(db, runId, callCount(), `days=${byDay.size} coins=${coins.length} failed=${failed.length}`);

const days = [...byDay.keys()].sort();
const at = (d: string) => byDay.get(d);
const fmt = (v: number) => `${(v / 1e9).toFixed(2)} B$`;
console.log(`meme-history: ${coins.length} coins (coverage of the category today ${coverage ? `${(coverage * 100).toFixed(1)}%` : "?"}), ${days.length} days ${days[0]} … ${days.at(-1)}, calls ${callCount()}, left today ${left()}`);
if (failed.length) console.log(`  failed: ${failed.join(", ")}`);
for (const d of [days[0], days[Math.floor(days.length / 4)], days[Math.floor(days.length / 2)], days[Math.floor((3 * days.length) / 4)], days.at(-1)!]) {
  console.log(`  ${d}  ${fmt(at(d)!.sum).padStart(9)}  coins with data ${at(d)!.coins}`);
}
await db.close();
