import { DEFINITIONS, lifetime, type Minute } from "../core/survival-rules";
import { cached } from "./db";
import { cg } from "./coingecko";
import type { Def } from "./overview";
import type { SurvivalData } from "./survival";

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
type Attr = Record<string, any>;

/** Simple per-IP limit for live reports (each costs 3–6 CoinGecko calls): 20 per 10 minutes per server instance. */
const hits = new Map<string, number[]>();
export function allowReport(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => t > now - 600_000);
  if (list.length >= 20) return false;
  list.push(now);
  hits.set(ip, list);
  return true;
}

/** A CoinGecko coin id (from Highlights or the movers table) to its Solana mint address. */
export async function mintFromCoin(id: string): Promise<string | null> {
  const coin = await cg<{ platforms?: Record<string, string>; detail_platforms?: Record<string, { contract_address?: string }> }>(`/coins/${encodeURIComponent(id)}`, { localization: false, tickers: false, market_data: false, community_data: false, developer_data: false }, 86_400);
  const mint = coin?.detail_platforms?.solana?.contract_address || coin?.platforms?.solana || null;
  return mint && B58.test(mint) ? mint : null;
}

async function minutesOf(pool: string, createdAt: number, maxPages = 3) {
  const minutes: Minute[] = [];
  let before: number | undefined;
  let complete = false;
  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string | number> = { aggregate: 1, limit: 1000, currency: "usd" };
    if (before) params.before_timestamp = before;
    const r = await cg<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(`/onchain/networks/solana/pools/${pool}/ohlcv/minute`, params, 300);
    const list = r?.data?.attributes?.ohlcv_list ?? [];
    for (const [t, open, high, , close, volume] of list) minutes.push({ t, volume: volume ?? 0, open, high, close });
    if (list.length < 1000) { complete = true; break; }
    before = Math.min(...list.map((c) => c[0]));
    if (before <= createdAt) { complete = true; break; }
  }
  return { minutes, complete };
}

/** Lottery multiple for one token, by the Odds rule (VWAP of minutes 5–15, peak held for two traded minutes). */
function multiple(minutes: Minute[], createdAt: number) {
  const from = createdAt + 300, to = createdAt + 900;
  const w = minutes.filter((m) => m.t >= from && m.t < to && m.close != null && m.volume > 0);
  const vol = w.reduce((s, m) => s + m.volume, 0);
  if (!vol) return null;
  const base = w.reduce((s, m) => s + m.close! * m.volume, 0) / vol;
  const later = minutes.filter((m) => m.t >= to && m.close != null).sort((a, b) => a.t - b.t);
  let peak = 0;
  for (let i = 0; i + 1 < later.length; i++) if (later[i].volume >= 50) peak = Math.max(peak, Math.min(later[i].close!, later[i + 1].close!));
  return peak ? peak / base : null;
}

export type TokenReport = Awaited<ReturnType<typeof tokenReport>>;

/** Everything about one token, live: identity, launch, status by the chosen definition, place on its launchpad's curve. */
export async function tokenReport(address: string, def: Def) {
  if (!B58.test(address)) return { error: "Not a Solana address (32–44 base58 characters)." } as const;
  const [token, info] = await Promise.all([
    cg<{ data?: { attributes: Attr }; included?: Array<{ id: string; type: string; attributes: Attr; relationships?: Attr }> }>(`/onchain/networks/solana/tokens/${address}`, { include: "top_pools" }, 300),
    cg<{ data?: { attributes: Attr } }>(`/onchain/networks/solana/tokens/${address}/info`, {}, 900),
  ]);
  if (!token?.data) return { error: "CoinGecko has no on-chain data for this address on Solana." } as const;
  const t = token.data.attributes, i = info?.data?.attributes ?? {};
  /* Only pools where this token is the base token: in a pool where it is the quote, the candles price the other token. */
  const pools = (token.included ?? []).filter((x) => x.type === "pool" && String(x.relationships?.base_token?.data?.id ?? "") === `solana_${address}`).map((p) => ({
    address: String(p.attributes.address), name: String(p.attributes.name), dex: String(p.relationships?.dex?.data?.id ?? "?"),
    createdAt: Date.parse(p.attributes.pool_created_at) / 1000, reserve: Number(p.attributes.reserve_in_usd ?? 0),
    volume24: Number(p.attributes.volume_usd?.h24 ?? 0), tx24: Number(p.attributes.transactions?.h24?.buys ?? 0) + Number(p.attributes.transactions?.h24?.sells ?? 0),
  }));
  if (!pools.length) return { error: "This token has no pool on Solana (as base token) that CoinGecko tracks." } as const;
  /* The launch: the oldest of its top pools. The token is measured on its most liquid pool from the launch on. */
  const launch = pools.reduce((a, b) => (b.createdAt < a.createdAt ? b : a));
  const main = pools.reduce((a, b) => (b.reserve > a.reserve ? b : a));
  const reads = await Promise.all([...new Set([launch.address, main.address])].map((p) => minutesOf(p, launch.createdAt)));
  const merged = new Map<number, Minute>();
  for (const r of reads) for (const m of r.minutes) {
    const e = merged.get(m.t);
    if (!e) merged.set(m.t, { ...m });
    else { if (m.volume > e.volume) Object.assign(e, { close: m.close, open: m.open, high: m.high }); e.volume += m.volume; }
  }
  const minutes = [...merged.values()];
  const complete = reads.every((r) => r.complete);
  const now = Date.now() / 1000;
  const definition = DEFINITIONS[def];
  const life = lifetime(minutes, launch.createdAt, now, definition);
  const ageHours = (now - launch.createdAt) / 3600;

  /* Cohort: the launchpad of the launch pool, if we track it */
  const surv = await cached<SurvivalData>(`survival:${def}`);
  const launchpadId = surv?.curves.some((c) => c.launchpad === launch.dex) ? launch.dex : null;
  const curve = launchpadId ? surv!.curves.find((c) => c.launchpad === launchpadId)! : surv?.all ?? null;
  const pointAt = (h: number) => curve?.points.filter((p) => p.hours <= h).at(-1) ?? null;
  const cohortAtAge = pointAt(Math.min(ageHours, 168));
  const cohortAtDeath = !life.censored ? pointAt(Math.max(1, life.hours)) : null;

  return {
    address, def,
    name: String(t.name ?? i.name ?? ""), symbol: String(t.symbol ?? i.symbol ?? ""), image: (i.image_url as string) ?? null,
    priceUsd: t.price_usd ? Number(t.price_usd) : null, fdvUsd: t.fdv_usd ? Number(t.fdv_usd) : null, coingeckoId: (i.coingecko_coin_id as string) ?? null,
    launch: { pool: launch.address, dex: launch.dex, createdAt: launch.createdAt, ageHours, launchpadId },
    pools: pools.slice(0, 5),
    status: { alive: life.censored, everAlive: life.everAlive, lifetimeHours: life.hours, tradedMinutes: minutes.length, complete },
    lastTrade: minutes.length ? Math.max(...minutes.map((m) => m.t)) : null,
    multiple: complete ? multiple(minutes, launch.createdAt) : null,
    traits: {
      gtScore: i.gt_score !== undefined && i.gt_score !== null ? Number(i.gt_score) : null,
      top10: i.holders?.distribution_percentage?.top_10 !== undefined ? Number(i.holders.distribution_percentage.top_10) : null,
      holders: i.holders?.count ?? null,
      devShare: i.developer_holding_percentage !== undefined && i.developer_holding_percentage !== null ? Number(i.developer_holding_percentage) : null,
      mint: i.mint_authority ?? null, freeze: i.freeze_authority ?? null,
      launchpadDetails: i.launchpad_details ?? null,
    },
    cohort: curve ? { launchpad: launchpadId, pools: curve.pools, everAlivePct: curve.everAlivePct, atAge: cohortAtAge, atDeath: cohortAtDeath, points: curve.points } : null,
    sampleDays: surv?.days ?? null,
  };
}
