import { readFileSync } from "node:fs";
import { callCount, cg } from "./cg.ts";

/**
 * "Will it survive?" steps 2-5 on pools from the 30-60 day cohort (probe-cohort.ts): history of dead pools (OHLCV from
 * creation, current pool data), token info, top holders and holders chart for small memecoins, recent pool trades.
 */
type Pool = { attributes: { name: string; address: string; pool_created_at: string; reserve_in_usd: string | null }; relationships: { dex: { data: { id: string } }; base_token: { data: { id: string } } } };
const picks = JSON.parse(readFileSync(new URL("../out/cohort-picks.json", import.meta.url), "utf8")) as { alive: Record<string, Pool[]>; dead: Pool[]; deadSwap: Pool[] };
const byName = (list: Pool[], name: string) => list.find((pool) => pool.attributes.name.startsWith(name))!;
const CASES = [
  { label: "dead on the curve (CHIBIKO, pump-fun, 0 tx/24h)", pool: byName(picks.alive["pump-fun"], "CHIBIKO") },
  { label: "dead after graduating (CRUMB, pumpswap, reserve 2 $)", pool: byName(picks.deadSwap, "CRUMB") },
  { label: "still trading a little (forest, pump-fun, 10 tx/24h)", pool: byName(picks.alive["pump-fun"], "forest") },
];
const iso = (t?: number) => (t ? new Date(t * 1000).toISOString().slice(0, 16) : "-");

for (const { label, pool } of CASES) {
  const address = pool.attributes.address;
  const token = pool.relationships.base_token.data.id.replace(/^solana_/, "");
  console.log(`\n=== ${label}\n    pool ${address} created ${pool.attributes.pool_created_at}, token ${token}`);

  for (const timeframe of ["day", "hour"] as const) {
    const ohlcv = await cg(`/onchain/networks/solana/pools/${address}/ohlcv/${timeframe}`, { limit: 1000, currency: "usd" }, `ohlcv-${pool.attributes.name.split(" ")[0]}-${timeframe}`);
    const list = ((ohlcv.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
    const volumes = list.map((candle) => candle[5]);
    console.log(`  ohlcv ${timeframe} → ${ohlcv.status} candles=${list.length} ${iso(list.at(-1)?.[0])} … ${iso(list[0]?.[0])}  volume first/last candle ${Math.round(volumes.at(-1) ?? 0)}/${Math.round(volumes[0] ?? 0)} $ ${ohlcv.status !== 200 ? JSON.stringify(ohlcv.body).slice(0, 160) : ""}`);
  }

  const trades = await cg(`/onchain/networks/solana/pools/${address}/trades`, {}, `pool-trades-${pool.attributes.name.split(" ")[0]}`);
  const rows = ((trades.body as { data?: Array<{ attributes: { kind: string; block_timestamp: string; volume_in_usd: string; tx_from_address: string } }> }).data ?? []);
  const buyers = new Set(rows.filter((row) => row.attributes.kind === "buy").map((row) => row.attributes.tx_from_address));
  const sellers = new Set(rows.filter((row) => row.attributes.kind === "sell").map((row) => row.attributes.tx_from_address));
  console.log(`  pool trades → ${trades.status} rows=${rows.length} buys=${rows.filter((row) => row.attributes.kind === "buy").length} sells=${rows.filter((row) => row.attributes.kind === "sell").length} buyers=${buyers.size} sellers=${sellers.size} ${rows.at(-1)?.attributes.block_timestamp ?? ""} … ${rows[0]?.attributes.block_timestamp ?? ""}`);

  const info = await cg(`/onchain/networks/solana/tokens/${token}/info`, {}, `token-info-${pool.attributes.name.split(" ")[0]}`);
  const a = ((info.body as { data?: { attributes?: Record<string, unknown> } }).data?.attributes ?? {});
  console.log(`  token info → ${info.status} gt_score=${a.gt_score} details=${JSON.stringify(a.gt_score_details)} holders=${JSON.stringify(a.holders)} mint=${a.mint_authority} freeze=${a.freeze_authority} honeypot=${a.is_honeypot} nsfw=${a.is_nsfw} dev=${a.developer_address ? "yes" : "null"} devHolding=${a.developer_holding_percentage} launchpad=${JSON.stringify(a.launchpad_details)} coingecko_coin_id=${a.coingecko_coin_id}`);

  const holders = await cg(`/onchain/networks/solana/tokens/${token}/top_holders`, { holders: 40 }, `top-holders-${pool.attributes.name.split(" ")[0]}`);
  const list = ((holders.body as { data?: { attributes?: { holders?: Array<{ percentage: string; label: string | null }>; last_updated_at?: string } } }).data?.attributes);
  console.log(`  top_holders → ${holders.status} returned=${list?.holders?.length ?? 0} top1=${list?.holders?.[0]?.percentage ?? "-"} % labels=${(list?.holders ?? []).filter((h) => h.label).map((h) => h.label).slice(0, 3).join(", ") || "-"} updated=${list?.last_updated_at ?? "-"} ${holders.status !== 200 ? JSON.stringify(holders.body).slice(0, 160) : ""}`);

  const chart = await cg(`/onchain/networks/solana/tokens/${token}/holders_chart`, { days: "max" }, `holders-chart-${pool.attributes.name.split(" ")[0]}`);
  const points = ((chart.body as { data?: { attributes?: { token_holders_list?: Array<[string, number]> } } }).data?.attributes?.token_holders_list ?? []);
  console.log(`  holders_chart max → ${chart.status} points=${points.length} ${JSON.stringify(points[0] ?? null)} … ${JSON.stringify(points.at(-1) ?? null)}`);
}
console.log(`\ncalls: ${callCount()}`);
