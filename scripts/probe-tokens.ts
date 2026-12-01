import { writeFileSync } from "node:fs";
import { callCount, cg, shape } from "./cg.ts";

/** Step 4: token-level endpoints on Solana (a fresh pump.fun token and JUP), the megafilter, news and insights. */
const GEEG = "FFGYqqDdULAQfjg1uUm1usfE8fJSLyKnVBpqZsPGpump";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const shapes: Record<string, unknown> = {};
const show = (label: string, result: { status: number; ms: number; body: unknown }, extra = "") => {
  console.log(`${label} → ${result.status} ${result.ms} ms ${extra}`);
  shapes[label] = shape(result.body, 5);
};

for (const [name, token] of [["geeg", GEEG], ["jup", JUP]] as const) {
  const info = await cg(`/onchain/networks/solana/tokens/${token}/info`, {}, `token-info-${name}`);
  const a = ((info.body as { data?: { attributes?: Record<string, unknown> } }).data?.attributes ?? {});
  show(`token info ${name}`, info, JSON.stringify({ gt_score: a.gt_score, gt_score_details: a.gt_score_details, gt_verified: a.gt_verified, holders: a.holders, mint_authority: a.mint_authority, freeze_authority: a.freeze_authority, is_honeypot: a.is_honeypot, developer_holding_percentage: a.developer_holding_percentage, launchpad_details: a.launchpad_details, categories: a.categories }));
}

for (const days of ["30", "max"] as const) {
  const chart = await cg(`/onchain/networks/solana/tokens/${JUP}/holders_chart`, { days }, `holders-chart-jup-${days}`);
  const list = ((chart.body as { data?: { attributes?: { token_holders_list?: Array<[string, number]> } } }).data?.attributes?.token_holders_list ?? []);
  show(`holders_chart jup ${days}`, chart, `points=${list.length} first=${JSON.stringify(list[0])} last=${JSON.stringify(list.at(-1))}`);
}

/* OHLCV is per pool: JUP's top pool from the token's pools. */
const pools = await cg(`/onchain/networks/solana/tokens/${JUP}/pools`, { page: 1 }, "jup-pools");
const pool = ((pools.body as { data?: Array<{ attributes: { address: string; name: string } }> }).data ?? [])[0]?.attributes;
show("token pools jup", pools, `top pool ${pool?.name} ${pool?.address}`);
if (pool) {
  const ohlcv = await cg(`/onchain/networks/solana/pools/${pool.address}/ohlcv/day`, { limit: 1000, currency: "usd", before_timestamp: Math.floor(Date.now() / 1000) }, "ohlcv-jup-day");
  const list = ((ohlcv.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
  const iso = (t?: number) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : "-");
  show("ohlcv jup day limit=1000", ohlcv, `candles=${list.length} ${iso(list.at(-1)?.[0])} … ${iso(list[0]?.[0])}`);
}

const mega = await cg("/onchain/pools/megafilter", { networks: "solana", sort: "h24_volume_usd_desc", reserve_in_usd_min: 50000, checks: "good_gt_score,on_coingecko", include: "base_token" }, "megafilter-solana");
const megaPools = ((mega.body as { data?: Array<{ attributes: { name: string } }> }).data ?? []);
show("megafilter solana", mega, `pools=${megaPools.length} first=${megaPools.slice(0, 5).map((p) => p.attributes.name).join(" | ")}`);
const megaHoneypot = await cg("/onchain/pools/megafilter", { networks: "solana", checks: "no_honeypot" }, "megafilter-solana-no-honeypot");
show("megafilter solana checks=no_honeypot", megaHoneypot, JSON.stringify(megaHoneypot.body).slice(0, 200));

const news = await cg("/news", { per_page: 5, coin_id: "solana" }, "news-solana");
show("news coin_id=solana", news, Array.isArray(news.body) ? `items=${news.body.length} first=${JSON.stringify((news.body as Array<Record<string, unknown>>)[0]).slice(0, 300)}` : JSON.stringify(news.body).slice(0, 200));
const insights = await cg("/insights", { per_page: 5, coin_id: "jupiter-exchange-solana" }, "insights-jup");
show("insights coin_id=jupiter-exchange-solana", insights, Array.isArray(insights.body) ? `items=${insights.body.length} first=${JSON.stringify((insights.body as Array<Record<string, unknown>>)[0]).slice(0, 300)}` : JSON.stringify(insights.body).slice(0, 200));

const key = await cg("/key");
const k = key.body as Record<string, unknown>;
console.log(`\n/key: plan=${k.plan} rpm=${k.rate_limit_request_per_minute} used=${k.current_total_monthly_calls} remaining=${k.current_remaining_monthly_calls}`);
console.log(`calls this script: ${callCount()}`);
writeFileSync(new URL("../out/tokens-shapes.json", import.meta.url), JSON.stringify(shapes, null, 2));
