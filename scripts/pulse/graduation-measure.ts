import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { callCount, cg } from "../cg.ts";
import { summarizeMeasured, type Measured } from "../../lib/core/graduation-measured.ts";
import { openStore } from "./store.ts";

/**
 * One-off measurement for "The graduation second" (Matej, 7 December 2026; about 200 calls confirmed). For every sampled
 * pump.fun graduate the launch pool (the bonding curve) and the new PumpSwap pool are read APART (our ohlcv_minutes holds
 * them merged in one series, so the graduation minute is mixed there):
 *   curve       1 call: minute candles of the launch pool up to a few minutes after graduation
 *   new pool    1 call: minute candles of the migrated pool for its first half hour
 *   curve end   the HIGH of the curve's last traded minute: a pump.fun curve completes at its highest price (the last
 *               buy takes the last tokens); that minute's close can be a later odd print (Warren: high 2.87e-5, close
 *               1.54e-5, while the hand check, trade by trade, ended the curve at about 2.87e-5)
 *   lastMinute  curve end against the close of the curve's traded minute before
 *   transition  first PumpSwap price (open of its first traded minute) against the curve end
 *   completed   the curve ended at its highest price of the half hour read (within 10%), as a completed curve does;
 *               the others are real migrations by timing (last curve trade in the graduation minute, GeckoTerminal
 *               completed=1), but their minute prices end below the curve's starting price, which a pump.fun curve
 *               cannot do (7 December 2026: 59 of 116). Only completed graduates are counted.
 * Only SELECTs on the database; the capture is not changed. Writes out/graduation-measure.json, which is kept as a static
 * table (lib/measured/graduation-measured.json) with the date of the measurement.
 *   npx tsx scripts/pulse/graduation-measure.ts [--limit N]
 */
type Candle = { t: number; open: number; high: number; close: number; volume: number };
const args = process.argv.slice(2);
const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : Infinity;

const db = await openStore();
const grads = (await db.all<{ address: string; name: string | null; migrated_pool: string; migrated_created_at: string }>(
  "SELECT p.address, p.name, g.migrated_pool, g.migrated_created_at FROM pools p JOIN graduations g ON g.address = p.address WHERE p.launchpad = 'pump-fun' AND g.migrated_pool IS NOT NULL AND g.migrated_created_at IS NOT NULL ORDER BY g.migrated_created_at"
)).slice(0, limit);
await db.close();

async function candles(pool: string, before: number, n: number): Promise<Candle[] | null> {
  const r = await cg(`/onchain/networks/solana/pools/${pool}/ohlcv/minute`, { aggregate: 1, limit: n, currency: "usd", before_timestamp: before });
  if (r.status !== 200) return null;
  const list = ((r.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
  return list.map(([t, open, high, , close, volume]) => ({ t, open, high, close, volume: volume ?? 0 })).filter((c) => c.volume > 0 && c.close > 0).sort((a, b) => a.t - b.t);
}

const rows = [];
for (const g of grads) {
  const gSec = Math.floor(Date.parse(g.migrated_created_at) / 1000);
  const gMin = Math.floor(gSec / 60) * 60;
  const curve = await candles(g.address, gMin + 5 * 60, 30);
  const fresh = await candles(g.migrated_pool, gMin + 30 * 60, 60);
  const row: Record<string, unknown> = { address: g.address, name: g.name, migratedPool: g.migrated_pool, graduatedAt: g.migrated_created_at };
  if (!curve || !fresh) { rows.push({ ...row, missing: !curve ? "curve read failed" : "new pool read failed" }); continue; }
  const onCurve = curve.filter((c) => c.t <= gMin);
  const last = onCurve.at(-1), prev = onCurve.at(-2);
  const first = fresh.find((c) => c.t >= gMin - 60);
  if (!last || !prev) { rows.push({ ...row, missing: "fewer than two curve minutes" }); continue; }
  rows.push({
    ...row,
    curveAfter: curve.filter((c) => c.t > gMin).length, curveMax: Math.max(...curve.map((c) => c.high)),
    completed: last.high >= 0.9 * Math.max(...curve.map((c) => c.high)),
    curvePrev: { t: prev.t, close: prev.close }, curveLast: { t: last.t, open: last.open, high: last.high, close: last.close, volume: last.volume },
    newFirst: first ? { t: first.t, open: first.open, close: first.close } : null,
    lastMinute: last.high / prev.close,
    transition: first ? first.open / last.high : null,
    minutesBetween: first ? (first.t - last.t) / 60 : null,
  });
}
const out = { measuredAt: new Date().toISOString(), calls: callCount(), graduates: grads.length, rows };
mkdirSync(resolve("out"), { recursive: true });
writeFileSync(resolve("out", "graduation-measure.json"), JSON.stringify(out, null, 1));
const sum = summarizeMeasured(out as unknown as Measured);
console.log(`graduates ${sum.graduates}, read ${sum.read}, completed ${sum.completed}, not completed ${sum.notCompleted}, calls ${out.calls}`);
console.log(`last minute of the curve: median ${sum.lastMinutePct?.toFixed(1)}%, at least 2×: ${sum.doubled} of ${sum.completed}`);
console.log(`curve → PumpSwap: median ${sum.transitionPct?.toFixed(1)}% (n=${sum.transitionN}), within ±10%: ${sum.closeK}`);
