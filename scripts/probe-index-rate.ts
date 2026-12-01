import { cg } from "./cg.ts";
/** How many pump-fun pools per hour the megafilter holds today, against 30-60 days ago (about 200 a day): one call each. */
type Pool = { attributes: { pool_created_at: string } };
for (const [label, params] of [["created 14-15 days ago", { pool_created_hour_min: 336, pool_created_hour_max: 360 }], ["created 21-22 days ago", { pool_created_hour_min: 504, pool_created_hour_max: 528 }]] as const) {
  const result = await cg("/onchain/pools/megafilter", { networks: "solana", dexes: "pump-fun", sort: "pool_created_at_desc", ...params }, `index-rate-${label.replace(/\s+/g, "-")}`);
  const rows = ((result.body as { data?: Pool[] }).data ?? []).map((row) => Date.parse(row.attributes.pool_created_at)).sort();
  const spanMin = rows.length > 1 ? (rows.at(-1)! - rows[0]) / 60_000 : 0;
  console.log(`${label} → ${result.status} rows=${rows.length} span=${spanMin.toFixed(1)} min → about ${spanMin > 0 ? Math.round((rows.length - 1) / spanMin * 60 * 24) : "?"} pools/day in the index`);
}
