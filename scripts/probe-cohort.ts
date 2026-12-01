import { writeFileSync } from "node:fs";
import { callCount, cg } from "./cg.ts";

/**
 * "Will it survive?" step 1: a cohort of Solana pools created 30-60 days ago, by launchpad or DEX, from the megafilter.
 * How deep the pages go, whether dead pools (no liquidity) are in it, and pools by category.
 */
type Pool = { id: string; attributes: { name: string; address: string; pool_created_at: string; reserve_in_usd: string | null; fdv_usd: string | null; volume_usd: { h24: string }; transactions: { h24: { buys: number; sells: number } } }; relationships: { dex: { data: { id: string } }; base_token: { data: { id: string } } } };
const pools = (body: unknown) => ((body as { data?: Pool[] }).data ?? []);
const line = (pool: Pool) => `${pool.attributes.name.padEnd(26)} ${pool.attributes.pool_created_at.slice(0, 10)} dex=${pool.relationships.dex.data.id} reserve=${Math.round(Number(pool.attributes.reserve_in_usd ?? 0))}$ fdv=${Math.round(Number(pool.attributes.fdv_usd ?? 0))}$ vol24=${Math.round(Number(pool.attributes.volume_usd.h24))}$ tx24=${pool.attributes.transactions.h24.buys + pool.attributes.transactions.h24.sells}`;
const COHORT = { pool_created_hour_min: 720, pool_created_hour_max: 1440 };
const keep: Record<string, Pool[]> = {};

for (const dex of ["pump-fun", "pumpswap", "letsbonk-fun"]) {
  for (const page of dex === "pump-fun" ? [1, 10, 100, 500] : [1]) {
    const result = await cg("/onchain/pools/megafilter", { networks: "solana", dexes: dex, ...COHORT, sort: "pool_created_at_desc", page }, `cohort-${dex}-p${page}`);
    const rows = pools(result.body);
    console.log(`megafilter dex=${dex} 30-60d page ${page} → ${result.status} ${result.ms} ms rows=${rows.length} ${rows.length ? `${rows.at(-1)!.attributes.pool_created_at} … ${rows[0].attributes.pool_created_at}` : JSON.stringify(result.body).slice(0, 160)}`);
    if (page === 1) keep[dex] = rows;
  }
}
console.log("\npump-fun cohort, page 1:");
for (const pool of keep["pump-fun"] ?? []) console.log(`  ${line(pool)}`);

/* Dead pools: is a pool with (almost) no liquidity still in the megafilter? */
const dead = await cg("/onchain/pools/megafilter", { networks: "solana", dexes: "pump-fun", ...COHORT, reserve_in_usd_max: 100, sort: "pool_created_at_desc" }, "cohort-pump-fun-dead");
console.log(`\nmegafilter pump-fun 30-60d reserve ≤ 100 $ → ${dead.status} rows=${pools(dead.body).length}`);
for (const pool of pools(dead.body).slice(0, 5)) console.log(`  ${line(pool)}`);
/* The same with no age filter: the default may hide stale pools. */
const deadSwap = await cg("/onchain/pools/megafilter", { networks: "solana", dexes: "pumpswap", ...COHORT, reserve_in_usd_max: 500, sort: "pool_created_at_desc" }, "cohort-pumpswap-dead");
console.log(`megafilter pumpswap 30-60d reserve ≤ 500 $ → ${deadSwap.status} rows=${pools(deadSwap.body).length}`);
for (const pool of pools(deadSwap.body).slice(0, 5)) console.log(`  ${line(pool)}`);

/* Pools by category, newest first. */
const category = await cg("/onchain/categories/pump-fun/pools", { page: 1, sort: "pool_created_at_desc" }, "category-pump-fun-pools");
const categoryRows = pools(category.body);
console.log(`\ncategories/pump-fun/pools → ${category.status} rows=${categoryRows.length} ${categoryRows.length ? `${categoryRows.at(-1)!.attributes.pool_created_at} … ${categoryRows[0].attributes.pool_created_at}` : JSON.stringify(category.body).slice(0, 200)}`);

writeFileSync(new URL("../out/cohort-picks.json", import.meta.url), JSON.stringify({ alive: keep, dead: pools(dead.body).slice(0, 5), deadSwap: pools(deadSwap.body).slice(0, 5) }, null, 2));
console.log(`calls: ${callCount()}`);
