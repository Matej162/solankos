import { cg } from "./cg.ts";
/** Solana-ecosystem categories for narrative rotation: market data per category (one call), and the id list (one call). */
const list = await cg("/coins/categories", { order: "market_cap_change_24h_desc" }, "categories-market");
const rows = (Array.isArray(list.body) ? list.body : []) as Array<Record<string, any>>;
const solana = rows.filter((row) => /solana|pump|bonk|jupiter|raydium|meteora|believe|bags/i.test(`${row.id} ${row.name}`));
console.log(`/coins/categories → ${list.status}, ${rows.length} categories, ${solana.length} about Solana; fields: ${Object.keys(rows[0] ?? {}).join(",")}`);
for (const row of solana.slice(0, 25)) console.log(`  ${String(row.id).padEnd(34)} mcap=${Math.round(row.market_cap ?? 0).toLocaleString("en-US")} 24h=${row.market_cap_change_24h?.toFixed?.(1) ?? "-"}% vol=${Math.round(row.volume_24h ?? 0).toLocaleString("en-US")} top3=${(row.top_3_coins_id ?? []).join(",")}`);
