import { writeFileSync } from "node:fs";
import { callCount, cg, shape, type CgResult } from "./cg.ts";

/**
 * Step 2: the wallet endpoints on three real Solana wallets (picked in discover*.ts from CoinGecko's own top traders and
 * top holders; labels describe the trading, not the owner). How far back trades and transfers go is measured with 30-day
 * windows in January 2026, June 2026 and June 2025, the API's own maximum window.
 */

export const WALLETS = [
  { profile: "active trader", address: "8wWW9nkfvyfAbcmS2iJPfuMMRiZhKkvoLntdHVDS5aSa", from: "JUP top traders: 70 buys, 235 sells" },
  { profile: "long-term holder", address: "6QqVvibpcQpju2QCqR7pdD4dzFKdAEDrCFAFCscFmCy6", from: "JUP top holders #37: 18 buys, 0 sells" },
  { profile: "memecoin degen", address: "Bapcdwy318WjUcQhUiZWgUksdZpRSWWWsXfvWKf31nH9", from: "geeg (pump.fun, 30 Nov 2026) top traders: 27 buys, 25 sells" },
] as const;

const WINDOWS = [
  { name: "default (no from/to)", from: undefined, to: undefined },
  { name: "2026-06", from: "2026-06-01", to: "2026-06-30" },
  { name: "2026-01", from: "2026-01-01", to: "2026-01-30" },
  { name: "2025-06", from: "2025-06-01", to: "2025-06-30" },
] as const;

type Row = Record<string, unknown>;
const data = (result: CgResult) => (result.body as { data?: unknown })?.data;
const items = (result: CgResult) => (Array.isArray(data(result)) ? (data(result) as Array<{ attributes: Row }>) : []);
const nextCursor = (result: CgResult) => ((result.body as { meta?: { next_cursor?: string | null } })?.meta?.next_cursor ?? null);
const errorText = (result: CgResult) => (result.status === 200 ? "" : ` ${JSON.stringify(result.body).slice(0, 200)}`);

const report: Row = { at: new Date().toISOString(), wallets: [] as Row[] };
const shapes: Row = {};

for (const [index, wallet] of WALLETS.entries()) {
  const short = `w${index + 1}`;
  console.log(`\n=== ${wallet.profile} ${wallet.address} (${wallet.from})`);
  const entry: Row = { ...wallet };

  const balances = await cg(`/onchain/wallets/${wallet.address}/balances`, { networks: "solana", per_page: 100 }, `${short}-balances`);
  const balanceAttrs = (data(balances) as { attributes?: Row })?.attributes ?? {};
  const holdings = (balanceAttrs.balances as Row[] | undefined) ?? [];
  entry.balances = {
    status: balances.status, ms: balances.ms, totalValueUsd: balanceAttrs.total_value_usd, totalHoldings: balanceAttrs.total_holdings,
    returned: holdings.length, unpriced: holdings.filter((h) => h.value_usd == null).length, withCoingeckoId: holdings.filter((h) => h.coingecko_coin_id).length,
    top: holdings.slice(0, 5).map((h) => `${h.symbol} ${h.value_usd ?? "?"}$`),
  };
  console.log(`balances → ${balances.status} ${balances.ms} ms`, entry.balances, errorText(balances));
  shapes.balances ??= shape(balances.body, 5);

  const pnl = await cg(`/onchain/wallets/${wallet.address}/pnl`, { networks: "solana", per_page: 300 }, `${short}-pnl`);
  const pnlAttrs = (data(pnl) as { attributes?: Row })?.attributes ?? {};
  const stats = (pnlAttrs.token_stats as Row[] | undefined) ?? [];
  const byRealized = [...stats].sort((a, b) => Number(b.realized_pnl_usd) - Number(a.realized_pnl_usd));
  entry.pnl = {
    status: pnl.status, ms: pnl.ms, realized: pnlAttrs.total_realized_pnl_usd, unrealized: pnlAttrs.total_unrealized_pnl_usd, totalTokens: pnlAttrs.total_tokens, returned: stats.length,
    best: byRealized.slice(0, 3).map((s) => `${s.symbol} ${Math.round(Number(s.realized_pnl_usd))}$ (${s.total_buy_count}b/${s.total_sell_count}s)`),
    worst: byRealized.slice(-3).map((s) => `${s.symbol} ${Math.round(Number(s.realized_pnl_usd))}$ (${s.total_buy_count}b/${s.total_sell_count}s)`),
    tradesCounted: stats.reduce((sum, s) => sum + Number(s.total_buy_count ?? 0) + Number(s.total_sell_count ?? 0), 0),
  };
  console.log(`pnl → ${pnl.status} ${pnl.ms} ms`, entry.pnl, errorText(pnl));
  shapes.pnl ??= shape(pnl.body, 5);

  for (const kind of ["trades", "transfers"] as const) {
    const windows: Row[] = [];
    for (const window of WINDOWS) {
      const result = await cg(`/onchain/networks/solana/wallets/${wallet.address}/${kind}`, { from: window.from, to: window.to, per_page: 300 }, `${short}-${kind}-${window.name.split(" ")[0]}`);
      const rows = items(result);
      const times = rows.map((row) => String(row.attributes.block_timestamp)).sort();
      windows.push({ window: window.name, status: result.status, ms: result.ms, rows: rows.length, nextCursor: Boolean(nextCursor(result)), oldest: times[0] ?? null, newest: times.at(-1) ?? null, error: errorText(result) || undefined });
      shapes[kind] ??= rows.length ? shape(result.body, 4) : undefined;
    }
    entry[kind] = windows;
    console.log(`${kind}:`);
    for (const w of windows) console.log(`  ${String(w.window).padEnd(22)} → ${w.status} ${String(w.ms).padStart(5)} ms  rows=${String(w.rows).padStart(3)} more=${w.nextCursor} ${w.oldest ?? ""} … ${w.newest ?? ""}${w.error ?? ""}`);
  }
  (report.wallets as Row[]).push(entry);
}

report.calls = callCount();
writeFileSync(new URL("../out/wallets-report.json", import.meta.url), JSON.stringify({ report, shapes }, null, 2));
console.log(`\ncalls: ${callCount()} · saved out/wallets-report.json`);
