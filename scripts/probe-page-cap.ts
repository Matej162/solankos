import { cg } from "./cg.ts";
/** Is there a page cap in the megafilter? pump-fun pools created 2-3 days ago (about 50k a day), pages 1000 and 2400. */
type Pool = { attributes: { pool_created_at: string } };
for (const page of [1000, 2400]) {
  const result = await cg("/onchain/pools/megafilter", { networks: "solana", dexes: "pump-fun", sort: "pool_created_at_desc", pool_created_hour_min: 48, pool_created_hour_max: 72, page }, `page-cap-${page}`);
  const rows = ((result.body as { data?: Pool[] }).data ?? []);
  console.log(`page ${page} → ${result.status} ${result.ms} ms rows=${rows.length} ${rows[0]?.attributes.pool_created_at ?? JSON.stringify(result.body).slice(0, 200)}`);
}
