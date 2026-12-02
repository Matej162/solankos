import { callCount, cg } from "./cg.ts";

/**
 * Market part for Solana: what CoinGecko gives for the Overview and Highlights pages. About 25 calls; responses go to
 * out/market-*.json (git-ignored).
 *
 *   npx tsx scripts/probe-market.ts
 */
type Any = Record<string, any>;
const show = (label: string, r: { status: number; ms: number }, extra = "") => console.log(`${String(r.status).padEnd(4)} ${String(r.ms).padStart(5)} ms  ${label}  ${extra}`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16);
const usd = (v: number) => (Math.abs(v) >= 1e9 ? `${(v / 1e9).toFixed(2)} B$` : Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)} M$` : `${Math.round(v)} $`);

/* 1. SOL price and history */
let r = await cg("/simple/price", { ids: "solana", vs_currencies: "usd", include_market_cap: true, include_24hr_vol: true, include_24hr_change: true, include_last_updated_at: true }, "market-sol-price");
show("simple/price solana", r, JSON.stringify((r.body as Any).solana));
for (const days of [1, 90, 365, "max"] as const) {
  r = await cg("/coins/solana/market_chart", { vs_currency: "usd", days }, `market-sol-chart-${days}`);
  const prices = ((r.body as Any).prices ?? []) as number[][];
  const step = prices.length > 1 ? (prices[1][0] - prices[0][0]) / 60_000 : 0;
  show(`coins/solana/market_chart days=${days}`, r, `points ${prices.length}, step ${step.toFixed(0)} min, ${prices.length ? `${iso(prices[0][0])} … ${iso(prices.at(-1)![0])}` : ""}`);
}
r = await cg("/coins/solana/ohlc", { vs_currency: "usd", days: 30 }, "market-sol-ohlc-30");
show("coins/solana/ohlc days=30", r, `candles ${Array.isArray(r.body) ? (r.body as unknown[]).length : "-"}`);

/* 2-4. categories: Solana ecosystem, Solana meme, stablecoins */
r = await cg("/coins/categories", {}, "market-categories");
const categories = (r.body as Any[]) ?? [];
const solanaish = categories.filter((c) => /solana|sol-|spl|pump|bonk|stable/i.test(`${c.id} ${c.name}`));
show("coins/categories", r, `${categories.length} categories, ${solanaish.length} matching solana|stable|pump|bonk`);
for (const c of solanaish.sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0)).slice(0, 25)) {
  console.log(`       ${String(c.id).padEnd(34)} mcap ${usd(c.market_cap ?? 0).padStart(10)}  24h ${String(c.market_cap_change_24h?.toFixed?.(2) ?? "-").padStart(7)}%  vol ${usd(c.volume_24h ?? 0).padStart(10)}  updated ${c.updated_at ?? "-"}`);
}
for (const path of ["/coins/categories/solana-ecosystem/market_chart", "/coins/categories/solana-meme-coins/market_chart", "/coins/categories/solana-ecosystem"]) {
  r = await cg(path, { vs_currency: "usd", days: 30 }, `market-${path.split("/").slice(3).join("-")}`);
  show(path, r, JSON.stringify(r.body).slice(0, 160));
}
for (const category of ["solana-ecosystem", "solana-meme-coins"]) {
  r = await cg("/coins/markets", { vs_currency: "usd", category, order: "market_cap_desc", per_page: 250, page: 1, sparkline: false, price_change_percentage: "24h,7d" }, `market-markets-${category}`);
  const rows = (r.body as Any[]) ?? [];
  const sum = rows.reduce((s, x) => s + (x.market_cap ?? 0), 0);
  show(`coins/markets category=${category} page 1`, r, `${rows.length} coins, sum mcap ${usd(sum)}, top: ${rows.slice(0, 6).map((x) => `${x.symbol} ${usd(x.market_cap ?? 0)}`).join(", ")}`);
}

/* 4. stablecoins on Solana: the SPL mints' supply from the on-chain token endpoint */
const MINTS = { USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" };
r = await cg(`/onchain/networks/solana/tokens/multi/${Object.values(MINTS).join(",")}`, {}, "market-stables-solana");
for (const t of ((r.body as Any).data ?? []) as Any[]) {
  const a = t.attributes;
  show(`onchain token ${a.symbol}`, r, `total_supply ${a.total_supply} (decimals ${a.decimals}) → ${usd(Number(a.total_supply) / 10 ** Number(a.decimals))}; normalized ${a.normalized_total_supply ?? "-"}; market_cap_usd ${a.market_cap_usd ?? "-"}; fdv ${usd(Number(a.fdv_usd ?? 0))}`);
}
r = await cg("/coins/usd-coin", { localization: false, tickers: false, community_data: false, developer_data: false, market_data: true }, "market-usdc-coin");
const platforms = (r.body as Any).detail_platforms ?? {};
show("coins/usd-coin", r, `circulating ${usd((r.body as Any).market_data?.circulating_supply ?? 0)} (all chains); platforms ${Object.keys(platforms).length}; per-chain supply field: ${JSON.stringify(platforms.solana ?? {}).slice(0, 120)}`);

/* 5. highlights */
r = await cg("/coins/top_gainers_losers", { vs_currency: "usd", duration: "24h", top_coins: "1000" }, "market-gainers");
show("coins/top_gainers_losers (all chains)", r, `gainers ${((r.body as Any).top_gainers ?? []).length}, losers ${((r.body as Any).top_losers ?? []).length}`);
r = await cg("/coins/top_gainers_losers", { vs_currency: "usd", duration: "24h", category: "solana-ecosystem" }, "market-gainers-solana");
show("coins/top_gainers_losers category=solana-ecosystem", r, JSON.stringify(r.body).slice(0, 160));
r = await cg("/onchain/networks/solana/trending_pools", { duration: "24h" }, "market-trending-pools");
show("onchain solana trending_pools", r, `${((r.body as Any).data ?? []).length} pools: ${((r.body as Any).data ?? []).slice(0, 5).map((p: Any) => p.attributes.name).join(", ")}`);
r = await cg("/onchain/networks/solana/pools", { sort: "h24_volume_usd_desc" }, "market-top-volume-pools");
show("onchain solana pools by 24h volume", r, `${((r.body as Any).data ?? []).length} pools: ${((r.body as Any).data ?? []).slice(0, 5).map((p: Any) => `${p.attributes.name} ${usd(Number(p.attributes.volume_usd?.h24 ?? 0))}`).join(", ")}`);
r = await cg("/search/trending", {}, "market-search-trending");
show("search/trending", r, `coins ${((r.body as Any).coins ?? []).length}: ${((r.body as Any).coins ?? []).slice(0, 7).map((c: Any) => c.item.symbol).join(", ")}`);
r = await cg("/onchain/networks/solana/new_pools", {}, "market-new-pools");
show("onchain solana new_pools", r, `${((r.body as Any).data ?? []).length} pools`);

/* 6. news */
for (const [label, params] of [["coin_id=solana", { coin_id: "solana", per_page: 20 }], ["coin_id=bonk", { coin_id: "bonk", per_page: 20 }], ["coin_id=dogwifcoin", { coin_id: "dogwifcoin", per_page: 20 }], ["no filter", { per_page: 20 }]] as const) {
  r = await cg("/news", params, `market-news-${label.replace(/\W+/g, "-")}`);
  const list = (Array.isArray(r.body) ? r.body : (r.body as Any).data ?? []) as Any[];
  show(`news ${label}`, r, `${list.length} items, newest ${list[0]?.posted_at ?? "-"}, oldest ${list.at(-1)?.posted_at ?? "-"}: ${list.slice(0, 2).map((n) => n.title).join(" | ").slice(0, 140)}`);
}
r = await cg("/insights", { coin_id: "solana" }, "market-insights-solana");
const ins = (Array.isArray(r.body) ? r.body : (r.body as Any).data ?? []) as Any[];
show("insights coin_id=solana", r, `${ins.length} items, newest ${ins[0]?.posted_at ?? "-"}`);
console.log(`\ncalls: ${callCount()}`);
