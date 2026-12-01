import { callCount, cg } from "./cg.ts";

/** "Will it survive?" step 0: CoinGecko's ids for Solana's DEXes and launchpads, and its on-chain categories. */
const ids: string[] = [];
for (let page = 1; page <= 3; page++) {
  const result = await cg("/onchain/networks/solana/dexes", { page }, `dexes-solana-p${page}`);
  const rows = ((result.body as { data?: Array<{ id: string; attributes: { name: string } }> }).data ?? []);
  ids.push(...rows.map((row) => `${row.id} (${row.attributes.name})`));
  if (rows.length < 100) break;
}
console.log(`solana dexes: ${ids.length}`);
console.log(ids.filter((id) => /pump|raydium|launch|meteora|bonk|orca|moon|believe|boop|heaven|bags|jup/i.test(id)).join("\n"));

const categories = await cg("/onchain/categories", { page: 1, sort: "h24_volume_usd_desc" }, "onchain-categories");
const rows = ((categories.body as { data?: Array<{ id: string; attributes: { name: string } }> }).data ?? []);
console.log(`\ncategories → ${categories.status}, ${rows.length} on page 1`);
console.log(rows.map((row) => `${row.id} (${row.attributes.name})`).filter((text) => /pump|meme|launch|bonk|raydium|meteora|solana/i.test(text)).join("\n"));
console.log(`calls: ${callCount()}`);
