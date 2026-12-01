import { callCount, cg } from "./cg.ts";

/**
 * Step 1: three real Solana wallets of different profiles, picked from CoinGecko's own data (the same way the Builder
 * Kit picked its presets): top traders of a memecoin and of a fresh trending token, top holders of JUP. Labels describe
 * the trading, not the owner. Exchange and program wallets (with a label) are left out.
 */

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

type Trader = { address: string; label: string | null; type: string | null; realized_pnl_usd: string | number; total_buy_count: number; total_sell_count: number; total_buy_usd: string | number; token_balance: string | number };

const trending = await cg("/onchain/networks/solana/trending_pools", { include: "base_token", duration: "24h" }, "trending-pools-solana");
const pools = ((trending.body as { data?: Array<{ attributes: Record<string, unknown>; relationships: { base_token: { data: { id: string } } } }> }).data ?? []);
console.log(`trending_pools → ${trending.status}, ${pools.length} pools`, trending.headers);
for (const pool of pools.slice(0, 10)) {
  const a = pool.attributes;
  console.log(`  ${String(a.name).padEnd(28)} created ${String(a.pool_created_at).slice(0, 10)}  vol24h ${Math.round(Number((a.volume_usd as Record<string, string>)?.h24 ?? 0)).toLocaleString("en-US")} $  base ${pool.relationships.base_token.data.id}`);
}

const wifTraders = await cg(`/onchain/networks/solana/tokens/${WIF}/top_traders`, { traders: 50, include_address_label: true, sort: "realized_pnl_usd_desc" }, "top-traders-wif");
const traders = ((wifTraders.body as { data?: { attributes?: { traders?: Trader[] } } }).data?.attributes?.traders ?? []);
console.log(`\ntop_traders WIF → ${wifTraders.status}, ${traders.length} traders`);
for (const trader of [...traders].sort((a, b) => b.total_buy_count + b.total_sell_count - (a.total_buy_count + a.total_sell_count)).slice(0, 8)) {
  console.log(`  ${trader.address}  label=${trader.label ?? "-"} type=${trader.type ?? "-"} buys=${trader.total_buy_count} sells=${trader.total_sell_count} realized=${Math.round(Number(trader.realized_pnl_usd))} $`);
}

const jupHolders = await cg(`/onchain/networks/solana/tokens/${JUP}/top_holders`, { holders: 40, include_pnl_details: true }, "top-holders-jup");
const holders = ((jupHolders.body as { data?: { attributes?: { holders?: Array<Record<string, unknown>> } } }).data?.attributes?.holders ?? []);
console.log(`\ntop_holders JUP → ${jupHolders.status}, ${holders.length} holders`);
for (const holder of holders.slice(0, 40)) {
  if (holder.label) continue;
  console.log(`  #${holder.rank} ${holder.address}  ${Number(holder.percentage).toFixed(3)} %  buys=${holder.total_buy_count ?? "-"} sells=${holder.total_sell_count ?? "-"} avgBuy=${holder.average_buy_price_usd ?? "-"}`);
}
console.log(`\ncalls: ${callCount()}`);
