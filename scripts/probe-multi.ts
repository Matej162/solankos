import { readFileSync } from "node:fs";
import { cg } from "./cg.ts";
/** Can 30 pools or tokens be read in one call, and does tokens/multi carry the Token Info fields? Two calls. */
type Pool = { attributes: { address: string }; relationships: { base_token: { data: { id: string } } } };
const picks = JSON.parse(readFileSync(new URL("../out/cohort-picks.json", import.meta.url), "utf8")) as { alive: Record<string, Pool[]> };
const pools = picks.alive["pump-fun"].slice(0, 20);
const poolResult = await cg(`/onchain/networks/solana/pools/multi/${pools.map((p) => p.attributes.address).join(",")}`, {}, "pools-multi");
const rows = ((poolResult.body as { data?: Array<{ attributes: Record<string, unknown> }> }).data ?? []);
console.log(`pools/multi (20) → ${poolResult.status} rows=${rows.length} keys=${Object.keys(rows[0]?.attributes ?? {}).join(",")}`);
console.log(`  transactions.h24=${JSON.stringify(rows[0]?.attributes.transactions && (rows[0].attributes.transactions as Record<string, unknown>).h24)}`);
const tokens = pools.map((p) => p.relationships.base_token.data.id.replace(/^solana_/, ""));
const tokenResult = await cg(`/onchain/networks/solana/tokens/multi/${tokens.join(",")}`, {}, "tokens-multi");
const trows = ((tokenResult.body as { data?: Array<{ attributes: Record<string, unknown> }> }).data ?? []);
console.log(`tokens/multi (20) → ${tokenResult.status} rows=${trows.length} keys=${Object.keys(trows[0]?.attributes ?? {}).join(",")}`);
