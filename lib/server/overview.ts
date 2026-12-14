import { cached, query } from "./db";
import { cg, solChart, SOLANA_STABLE_MINTS, WSOL_MINT, type Category, type MarketCoin } from "./coingecko";

export type Def = "strict" | "default";
/* today: the latest daily sample in three parts (never alive, died, still alive), weighted; pct null under MIN_ALIVE */
type Part = { k: number; n: number; pct: number | null };
type Cohort = { window: string; windows?: string[]; windowEnd: string | null; windowHours?: number | null; sampled: number; eligible1h: number; alive1h: number; alive1hPct: number | null; launchesPerDay: number; today?: { never: Part; died: Part; alive: Part } } | null;
type Insight = { id: string; highlight: string; text: string; n?: string; note: string; link: string };
type EtfDay = { date: string; total: { flow: { value: number | null; reason?: string }; assets: { value: number | null } } };
type DegenWindow = { window: string; sampled: number; launches: number; alive24hShare: number | null; graduationShare: number | null; statusRead24?: number };

const pctChange = (now: number, before: number) => (before ? ((now - before) / before) * 100 : null);

/** Everything the Overview shows. Market numbers are live (cached 5–10 min); Pulse numbers come from the daily job. */
export async function overview(def: Def) {
  const [price, categories, stables, solYear, pulse, etf, degen, snapshots, picks] = await Promise.all([
    cg<{ solana: { usd: number; usd_market_cap: number; usd_24h_change: number } }>("/simple/price", { ids: "solana", vs_currencies: "usd", include_market_cap: true, include_24hr_change: true }, 300),
    cg<Category[]>("/coins/categories", {}, 600),
    cg<{ data: Array<{ attributes: { address: string; normalized_total_supply?: string; total_supply: string; decimals: number; image_url?: string | null } }> }>(`/onchain/networks/solana/tokens/multi/${[...Object.values(SOLANA_STABLE_MINTS), WSOL_MINT].join(",")}`, {}, 900),
    solChart("1Y"),
    cached<{ cohort: Cohort; insights: Insight[] }>(`overview:${def}`),
    cached<{ days: EtfDay[] }>("etf"),
    cached<{ dailyDays: number; minDays: number; windows: DegenWindow[] }>(`degen:${def}`),
    query<{ day: string; key: string; value: number; reconstructed: number; source: string }>(
      "SELECT day, key, value, reconstructed, source FROM market_snapshots WHERE key IN ('category:solana-meme-coins:market_cap', 'reconstructed:solana-meme-coins:market_cap_top50', 'stable:USDC:supply_solana', 'stable:USDT:supply_solana') ORDER BY day"
    ),
    /* Insight of the day: the stored picks by UTC date (lib/core/insight.ts) */
    cached<{ picks: Record<string, string> }>(`insight-picks:${def}`),
  ]);

  const sol = price?.solana ?? null;
  const meme = categories?.find((c) => c.id === "solana-meme-coins") ?? null;

  /* Stablecoins on Solana: SPL supply of USDC + USDT (live), and the change since the last daily snapshot before today */
  /* stablecoins only: the same call also returns Wrapped SOL, read for SOL's logo */
  const stableMints = new Set<string>(Object.values(SOLANA_STABLE_MINTS));
  const supply = (stables?.data ?? []).filter((t) => stableMints.has(t.attributes.address)).reduce((s, t) => s + Number(t.attributes.normalized_total_supply ?? Number(t.attributes.total_supply) / 10 ** t.attributes.decimals), 0);
  const logo = (mint: string) => (stables?.data ?? []).find((t) => t.attributes.address === mint)?.attributes.image_url ?? null;
  const logos = { sol: logo(WSOL_MINT), usdc: logo(SOLANA_STABLE_MINTS.USDC), usdt: logo(SOLANA_STABLE_MINTS.USDT) };
  const today = new Date().toISOString().slice(0, 10);
  const stableByDay = new Map<string, number>();
  for (const r of snapshots.filter((r) => r.key.startsWith("stable:"))) stableByDay.set(r.day, (stableByDay.get(r.day) ?? 0) + Number(r.value));
  const prevStableDay = [...stableByDay.keys()].filter((d) => d < today).sort().at(-1);
  const stableChange = prevStableDay && supply ? pctChange(supply, stableByDay.get(prevStableDay)!) : null;

  /* Dominance = numerator / SOL market cap (Method). Yesterday's from both 24 h changes. */
  const memeDom = sol && meme?.market_cap ? (meme.market_cap / sol.usd_market_cap) * 100 : null;
  const memeDomYesterday = sol && meme?.market_cap && meme.market_cap_change_24h !== null
    ? ((meme.market_cap / (1 + meme.market_cap_change_24h / 100)) / (sol.usd_market_cap / (1 + sol.usd_24h_change / 100))) * 100 : null;
  const stableDom = sol && supply ? (supply / sol.usd_market_cap) * 100 : null;

  /* SOL ETF: the latest day whose total flow was published */
  const etfLatest = [...(etf?.days ?? [])].reverse().find((d) => d.total.flow.value !== null) ?? null;

  /* Memecoin market cap: reconstructed history (top 50 today), then measured daily snapshots */
  const memeSeries: Array<{ t: number; v: number; reconstructed?: boolean }> = [
    ...snapshots.filter((r) => r.key.startsWith("reconstructed:") && r.day < (snapshots.find((s) => s.key === "category:solana-meme-coins:market_cap")?.day ?? "9999")).map((r) => ({ t: Date.parse(r.day), v: Number(r.value), reconstructed: true })),
    ...snapshots.filter((r) => r.key === "category:solana-meme-coins:market_cap").map((r) => ({ t: Date.parse(r.day), v: Number(r.value) })),
  ];
  /* Reconstructed days that jump more than 25% away from both neighbours and come back the next day are single-coin
   * data glitches (2 days in 365: 10 Feb and 12 Mar 2026); they are replaced by the neighbours' mean (Method). */
  for (let i = 1; i < memeSeries.length - 1; i++) {
    const [a, b, c] = [memeSeries[i - 1].v, memeSeries[i].v, memeSeries[i + 1].v];
    if (memeSeries[i].reconstructed && (b > 1.25 * Math.max(a, c) || b < 0.8 * Math.min(a, c))) memeSeries[i] = { ...memeSeries[i], v: (a + c) / 2 };
  }
  if (meme?.market_cap) memeSeries.push({ t: Date.now(), v: meme.market_cap });

  const solPoints = (solYear?.prices ?? []).map(([t, v]) => ({ t, v }));
  /* Coverage of the reconstruction, as recorded by meme-history.ts in the rows' source */
  const reconSource = snapshots.find((r) => r.key.startsWith("reconstructed:") && !r.key.endsWith(":coins"))?.source ?? "";
  const reconMatch = reconSource.match(/top (\d+) .*\((\d{4}-\d{2}-\d{2})\), coverage today ([\d.]+)%/);
  const recon = reconMatch ? { top: Number(reconMatch[1]), date: reconMatch[2], coveragePct: Number(reconMatch[3]) } : null;
  const measuredFrom = snapshots.find((r) => r.key === "category:solana-meme-coins:market_cap")?.day ?? null;

  return { logos, sol, meme, supply: supply || null, stableChange, memeDom, memeDomYesterday, stableDom, etfLatest, pulse, degen, memeSeries, solPoints, recon, measuredFrom, insightPicks: picks?.picks ?? {} };
}

/* ---------- sentences built from numbers ---------- */
const word = (x: number, up: string, down: string) => (x >= 0 ? up : down);

export function marketSentence(o: Awaited<ReturnType<typeof overview>>) {
  if (!o.sol || !o.meme || o.meme.market_cap_change_24h === null || o.memeDom === null || o.memeDomYesterday === null) return null;
  const s = o.sol.usd_24h_change, m = o.meme.market_cap_change_24h;
  const more = Math.abs(m) > Math.abs(s) ? "more than" : "less than";
  return `SOL ${word(s, "rose", "fell")} ${Math.abs(s).toFixed(1)}% in 24 h and Solana memecoins ${word(m, "rose", "fell")} ${Math.abs(m).toFixed(1)}%, ${more} SOL; meme dominance ${o.memeDom >= o.memeDomYesterday ? "rose" : "slipped"} to ${o.memeDom.toFixed(1)}%.`;
}

export function solSentence(points: Array<{ t: number; v: number }>) {
  if (points.length < 30) return null;
  const last = points.at(-1)!;
  const high = points.reduce((a, b) => (b.v > a.v ? b : a));
  const first = points[0];
  const monthAgo = points.find((p) => p.t >= last.t - 30 * 86_400_000) ?? first;
  const date = new Date(high.t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `SOL is ${((1 - last.v / high.v) * 100).toFixed(0)}% below its 1-year high of $${high.v.toFixed(0)} (${date}), ${word(last.v - first.v, "up", "down")} ${Math.abs(pctChange(last.v, first.v)!).toFixed(0)}% on the year (from $${first.v.toFixed(0)} a year ago) and ${word(last.v - monthAgo.v, "up", "down")} ${Math.abs(pctChange(last.v, monthAgo.v)!).toFixed(0)}% over 30 days.`;
}

export function memeSentence(series: Array<{ t: number; v: number; reconstructed?: boolean }>) {
  if (series.length < 30) return null;
  const last = series.at(-1)!;
  const peak = series.reduce((a, b) => (b.v > a.v ? b : a));
  const date = new Date(peak.t).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  return `Solana memecoins are worth ${Math.round((last.v / peak.v) * 100)}% of their peak in this window (${date}${peak.reconstructed ? ", reconstructed" : ""}). History before the daily record is rebuilt from today's top 50 memecoins and understates the past.`;
}

/** One snapshot of the movers for every page: Overview and Highlights call this with the same URL and cache time, so
 * they read the same cached response; each shows its time ("as of", newest last_updated). */
export const MOVERS_REVALIDATE = 300;

/** "Today's sample" in words (8 December 2026): "<n> tokens of ~<N> launches in the last <h> h (to <end> UTC)"; the
 * sample joins every capture window of the last ~24 h (cache.ts recentWindows). */
export function sampleText(c: { eligible1h: number; launchesPerDay: number; windowHours?: number | null; windowEnd: string | null }) {
  const h = c.windowHours ?? 24;
  const hours = Math.abs(h - Math.round(h)) < 0.05 ? String(Math.round(h)) : h.toFixed(1);
  const end = c.windowEnd ? new Date(c.windowEnd).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) : null;
  return `${c.eligible1h.toLocaleString("en-US")} tokens of ~${Math.round(c.launchesPerDay).toLocaleString("en-US")} launches in the last ${hours} h${end ? ` (to ${end} UTC)` : ""}`;
}

/** Top memecoin movers (live): the app filters by volume on the client. */
export async function memeMovers() {
  const list = await cg<MarketCoin[]>("/coins/markets", { vs_currency: "usd", category: "solana-meme-coins", order: "volume_desc", per_page: 150, page: 1, sparkline: true, price_change_percentage: "1h,24h,7d" }, MOVERS_REVALIDATE);
  return (list ?? []).map((c) => ({
    id: c.id, symbol: c.symbol.toUpperCase(), name: c.name, image: c.image, price: c.current_price, marketCap: c.market_cap, volume: c.total_volume,
    h1: c.price_change_percentage_1h_in_currency ?? null, h24: c.price_change_percentage_24h_in_currency ?? null, d7: c.price_change_percentage_7d_in_currency ?? null,
    spark: (c.sparkline_in_7d?.price ?? []).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 40)) === 0),
    /* all-time high from the same response (Highlights "Distance from ATH", 7 December 2026) */
    ath: c.ath ?? null, athChange: c.ath_change_percentage ?? null, athDate: c.ath_date ?? null,
    updated: c.last_updated ?? null,
  }));
}

/** "as of" for a movers snapshot: the newest last_updated in it, as HH:MM UTC. */
export function asOf(movers: Array<{ updated: string | null }>) {
  const t = movers.reduce((m, x) => (x.updated && x.updated > m ? x.updated : m), "");
  return t ? `${new Date(t).toISOString().slice(11, 16)} UTC` : null;
}
export type Mover = Awaited<ReturnType<typeof memeMovers>>[number];

/** The definition chosen on analysis pages (cookie), Loose by default (13 December 2026, Matej; before: strict). */
export function defFrom(value: string | undefined): Def {
  /* no choice yet (a first visit, a judge, a link preview bot): Loose (13 December 2026, Matej) */
  return value === "strict" ? "strict" : "default";
}

/** The site's address in shared posts, link cards and embed snippets: PULSE_SITE_URL, else the public domain
 * (14 December 2026: https://solankos.vercel.app; one place, lib/site.ts). */
export { siteUrl } from "@/lib/site";

/**
 * Three of today's market numbers for the News page's "Pulse today" box (8 December 2026): SOL price, Solana memecoins'
 * market cap and the last published SOL ETF net flow. The same CoinGecko requests as overview() (same URL, same
 * revalidate), so they share its cached responses; the ETF day comes from workspace_cache.
 */
export async function pulseToday() {
  const [price, categories, etf] = await Promise.all([
    cg<{ solana: { usd: number; usd_market_cap: number; usd_24h_change: number } }>("/simple/price", { ids: "solana", vs_currencies: "usd", include_market_cap: true, include_24hr_change: true }, 300),
    cg<Category[]>("/coins/categories", {}, 600),
    cached<{ days: EtfDay[] }>("etf"),
  ]);
  const meme = categories?.find((c) => c.id === "solana-meme-coins") ?? null;
  const etfLatest = [...(etf?.days ?? [])].reverse().find((d) => d.total.flow.value !== null) ?? null;
  return {
    sol: price?.solana ? { usd: price.solana.usd, change24: price.solana.usd_24h_change } : null,
    meme: meme?.market_cap ? { cap: meme.market_cap, change24: meme.market_cap_change_24h ?? null } : null,
    etf: etfLatest ? { date: etfLatest.date, flow: etfLatest.total.flow.value! } : null,
  };
}
