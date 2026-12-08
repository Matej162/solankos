import { cg } from "./coingecko";
import { isStablePair } from "../core/pools";

type Included = { id: string; type: string; attributes: Record<string, any> };
type PoolsResponse = { data?: Array<{ id: string; attributes: Record<string, any>; relationships?: Record<string, any> }>; included?: Included[] };

/**
 * Solana pools for Highlights (live, cached 10 min). A pool's base token counts as a tokenized stock only when
 * CoinGecko names it an xStock (e.g. "Tesla xStock"); no other guessing.
 */
async function pools(path: string, params: Record<string, string>) {
  const r = await cg<PoolsResponse>(path, { ...params, include: "base_token,dex" }, 600);
  const now = Date.now();
  const tokens = new Map((r?.included ?? []).filter((x) => x.type === "token").map((x) => [x.id, x.attributes]));
  const dexes = new Map((r?.included ?? []).filter((x) => x.type === "dex").map((x) => [x.id, x.attributes]));
  return (r?.data ?? []).filter((p) => !isStablePair(String(p.attributes.name ?? ""))).map((p) => {
    const a = p.attributes;
    const base = tokens.get(p.relationships?.base_token?.data?.id ?? "");
    const dexId = p.relationships?.dex?.data?.id ?? "";
    return {
      address: String(a.address), name: String(a.name), dex: String(dexes.get(dexId)?.name ?? dexId),
      baseAddress: base?.address ? String(base.address) : null, baseName: base?.name ? String(base.name) : null,
      /* the base token's logo from the same response (include=base_token) */
      image: typeof base?.image_url === "string" ? base.image_url : null,
      stock: /xStock/i.test(String(base?.name ?? "")),
      volume24: Number(a.volume_usd?.h24 ?? 0), change24: a.price_change_percentage?.h24 !== undefined ? Number(a.price_change_percentage.h24) : null,
      reserve: Number(a.reserve_in_usd ?? 0), ageHours: a.pool_created_at ? (now - Date.parse(a.pool_created_at)) / 3_600_000 : null,
    };
  });
}
export const trendingPools = () => pools("/onchain/networks/solana/trending_pools", { duration: "24h" });
export const topVolumePools = () => pools("/onchain/networks/solana/pools", { sort: "h24_volume_usd_desc" });
export type PoolRow = Awaited<ReturnType<typeof trendingPools>>[number];

/* image: CoinGecko's own copy of the article image (assets.coingecko.com), part of the /news response */
type NewsItem = { title: string; url: string; image?: string | null; source_name?: string; author?: string; posted_at: string; type?: string; related_coin_ids?: string[] };
type InsightItem = { title: string; description?: string; posted_at: string; related_coin_ids?: string[] };
const listOf = <T,>(r: unknown): T[] => (Array.isArray(r) ? (r as T[]) : ((r as { data?: T[] })?.data ?? []));

/**
 * News rule (approved by Matej, 3 December 2026). A title is kept when it
 *   1 is in English: no Turkish or South Slavic letters, no leading all-caps label such as "VIJESTI:" (common English
 *     labels like "BREAKING:" stay);
 *   2 is about Solana or what Pulse follows: Solana/SOL, a followed memecoin (TRUMP only as the all-caps ticker, so
 *     political Trump stories go), pump.fun, PumpSwap, Raydium, Meteora, Jupiter or memecoins;
 *   3 is not a promotion: presale, price prediction, "best … to buy", "next 100x".
 */
const FOREIGN = /[ğışçöüćčđžĞİŞÇÖÜĆČĐŽ]/;
const FOREIGN_LABEL = /^(?!BREAKING|JUST IN|UPDATE|EXCLUSIVE|WATCH|LIVE)[A-ZČŠŽĆĐ ]{3,}:/;
const TOPIC = /\bsolana\b|\bbonk\b|dogwifhat|\bpudgy\b|\bpengu\b|fartcoin|pump\.?fun|pumpswap|raydium|meteora|\bjupiter\b|meme ?coins?/i;
const TOPIC_CASED = /\bSOL\b|\bWIF\b|\bTRUMP\b/;
const PROMO = /presale|pre-sale|price prediction|\bbest\b.{0,40}\bto buy\b|next 100x/i;
export const keepNews = (title: string) => !FOREIGN.test(title) && !FOREIGN_LABEL.test(title) && (TOPIC.test(title) || TOPIC_CASED.test(title)) && !PROMO.test(title);

/** Solana news and insights, plus the few news items CoinGecko has for the largest Solana memecoins. */
export async function solanaNews() {
  const MEMES = ["bonk", "dogwifcoin", "pudgy-penguins", "official-trump", "fartcoin"];
  const [sol, insights, ...memes] = await Promise.all([
    cg<unknown>("/news", { coin_id: "solana", per_page: 20 }, 600),
    cg<unknown>("/insights", { coin_id: "solana" }, 600),
    ...MEMES.map((id) => cg<unknown>("/news", { coin_id: id, per_page: 10 }, 1800)),
  ]);
  const seen = new Set<string>();
  const news = [...listOf<NewsItem>(sol).map((n) => ({ ...n, topic: "solana" as const })), ...memes.flatMap((m, i) => listOf<NewsItem>(m).map((n) => ({ ...n, topic: MEMES[i] })))]
    .filter((n) => (seen.has(n.url) ? false : (seen.add(n.url), true)))
    .filter((n) => keepNews(n.title ?? ""))
    .sort((a, b) => Date.parse(b.posted_at) - Date.parse(a.posted_at));
  return { news, insights: listOf<InsightItem>(insights).sort((a, b) => Date.parse(b.posted_at) - Date.parse(a.posted_at)) };
}
