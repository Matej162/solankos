import { lotteryMultiple } from "../core/odds";
import { gridHourAt, outlook, shareOf, type Share } from "../core/outlook";
import { DEFINITIONS, lifetime, type Minute } from "../core/survival-rules";
import { launchOf, poolsShowMarket } from "../core/pools";
import { cached } from "./db";
import { cg, cgFresh } from "./coingecko";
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
    const r = await cgFresh<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(`/onchain/networks/solana/pools/${pool}/ohlcv/minute`, params);
    const list = r?.data?.attributes?.ohlcv_list ?? [];
    for (const [t, open, high, , close, volume] of list) minutes.push({ t, volume: volume ?? 0, open, high, close });
    if (list.length < 1000) { complete = true; break; }
    before = Math.min(...list.map((c) => c[0]));
    if (before <= createdAt) { complete = true; break; }
  }
  return { minutes, complete };
}

export type TokenReport = Awaited<ReturnType<typeof tokenReport>>;

/** Everything about one token, live: identity, launch, status by the chosen definition, place on its launchpad's curve. */
export async function tokenReport(address: string, def: Def) {
  if (!B58.test(address)) return { error: "Not a Solana address (32–44 base58 characters)." } as const;
  const [token, info] = await Promise.all([
    cgFresh<{ data?: { attributes: Attr }; included?: Array<{ id: string; type: string; attributes: Attr; relationships?: Attr }> }>(`/onchain/networks/solana/tokens/${address}`, { include: "top_pools" }),
    cgFresh<{ data?: { attributes: Attr } }>(`/onchain/networks/solana/tokens/${address}/info`, {}),
  ]);
  if (!token?.data) return { error: "CoinGecko has no on-chain data for this address on Solana." } as const;
  const t = token.data.attributes, i = info?.data?.attributes ?? {};
  /* Only pools where this token is the base token: in a pool where it is the quote, the candles price the other token. */
  const pools = (token.included ?? []).filter((x) => x.type === "pool" && String(x.relationships?.base_token?.data?.id ?? "") === `solana_${address}`).map((p) => ({
    address: String(p.attributes.address), name: String(p.attributes.name), dex: String(p.relationships?.dex?.data?.id ?? "?"),
    createdAt: Date.parse(p.attributes.pool_created_at) / 1000, reserve: Number(p.attributes.reserve_in_usd ?? 0),
    volume24: Number(p.attributes.volume_usd?.h24 ?? 0), tx24: Number(p.attributes.transactions?.h24?.buys ?? 0) + Number(p.attributes.transactions?.h24?.sells ?? 0),
    volume6: Number(p.attributes.volume_usd?.h6 ?? 0),
  }));
  if (!pools.length) return { error: "This token has no pool on Solana (as base token) that CoinGecko tracks." } as const;
  /* The launch (lib/core/pools.ts): known only when the oldest top pool is a launchpad's, or, for a graduated pump.fun
   * token, when CoinGecko gives the graduation time (launchpad_details.completed_at). Otherwise (old tokens: their launch
   * pool is no longer among the top pools, and many pools carry a re-index date) the page shows no age (8 December 2026).
   * A graduated token is measured from graduation. It has no cohort (7 December 2026): most new PumpSwap pools in our
   * sample are not graduated pump.fun tokens, so they are no cohort of graduates. */
  const details = i.launchpad_details as Attr | undefined;
  const completedAt = details?.completed && details.completed_at ? Date.parse(details.completed_at) / 1000 : null;
  const found = launchOf(pools, address, completedAt, details?.migrated_destination_pool_address ?? null);
  const launch = { ...found.pool, createdAt: found.at };
  const graduated = found.graduated && found.known;
  const oldestAt = Math.min(...pools.map((p) => p.createdAt));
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
  const candles = lifetime(minutes, launch.createdAt, now, definition);
  /* the pools' own last 24 h (lib/core/pools.ts): an active token is never "Dead", whatever the candles say */
  const byPools = !candles.censored && poolsShowMarket(pools, definition);
  const life = byPools ? { hours: (now - launch.createdAt) / 3600, censored: true, everAlive: true } : candles;
  const ageHours = (now - launch.createdAt) / 3600;

  /* Cohort: the launchpad of the launch pool, if we track it */
  const surv = await cached<SurvivalData>(`survival:${def}`);
  const launchpadId = found.known && !graduated && surv?.curves.some((c) => c.launchpad === launch.dex) ? launch.dex : null;
  /* a launchpad we do not sample has no cohort (5 December 2026): no curve, no outlook, the page says so */
  const curve = launchpadId ? surv!.curves.find((c) => c.launchpad === launchpadId)! : null;
  /* none beyond the curve's last shown hour (fewer than 5 sampled tokens alive that long, lib/core/best.ts) */
  const lastShown = curve?.points.at(-1)?.hours ?? -1;
  const pointAt = (h: number) => (h > lastShown ? null : curve?.points.filter((p) => p.hours <= h).at(-1) ?? null);
  /* One launchpad: plain k of n (tokens read at least that long after creation, alive then; lib/core/outlook.ts), shown
   * with at least 5 alive. Not a sampled launchpad: the all-launches curve, weighted (launchpads mixed). */
  const at = (h: number): (Partial<Share> & { share: number }) | null => {
    if (!launchpadId) { const p = pointAt(h); return p ? { share: p.survival } : null; }
    const kn = curve?.plain?.[gridHourAt(Math.min(h, 168))];
    return kn && kn[0] >= 5 ? shareOf(kn[0], kn[1]) : null;
  };
  const cohortAtAge = at(ageHours);
  const cohortAtDeath = !life.censored ? at(Math.max(1, life.hours)) : null;

  return {
    address, def,
    name: String(t.name ?? i.name ?? ""), symbol: String(t.symbol ?? i.symbol ?? ""), image: (i.image_url as string) ?? null,
    priceUsd: t.price_usd ? Number(t.price_usd) : null, fdvUsd: t.fdv_usd ? Number(t.fdv_usd) : null, coingeckoId: (i.coingecko_coin_id as string) ?? null,
    launch: { pool: launch.address, dex: launch.dex, createdAt: launch.createdAt, ageHours, launchpadId, known: found.known, oldestAt },
    pools: pools.slice(0, 5),
    status: { alive: life.censored, everAlive: life.everAlive, lifetimeHours: life.hours, lastRealAt: launch.createdAt + life.hours * 3600, tradedMinutes: minutes.length, complete, byPools },
    lastTrade: minutes.length ? Math.max(...minutes.map((m) => m.t)) : null,
    /* the lottery is measured from launch; a graduated token's clock starts at graduation, so none */
    multiple: complete && found.known && !graduated ? lotteryMultiple(minutes, launch.createdAt) : null,
    /* the pump.fun pool's time, only when it is earlier than graduation (CoinGecko sometimes gives it the graduation time) */
    graduated: graduated ? { launchedAt: (() => { const t = pools.find((p) => p.dex === "pump-fun")?.createdAt; return t !== undefined && t < launch.createdAt - 60 ? t : null; })() } : null,
    traits: {
      gtScore: i.gt_score !== undefined && i.gt_score !== null ? Number(i.gt_score) : null,
      top10: i.holders?.distribution_percentage?.top_10 !== undefined ? Number(i.holders.distribution_percentage.top_10) : null,
      holders: i.holders?.count ?? null,
      devShare: i.developer_holding_percentage !== undefined && i.developer_holding_percentage !== null ? Number(i.developer_holding_percentage) : null,
      mint: i.mint_authority ?? null, freeze: i.freeze_authority ?? null,
      launchpadDetails: i.launchpad_details ?? null,
    },
    cohort: curve ? { launchpad: launchpadId, pools: curve.pools, everAlivePct: curve.everAlivePct, atAge: cohortAtAge, atDeath: cohortAtDeath, points: curve.points, observedHours: curve.observedHours ?? null } : null,
    /* S(age + h) / S(age) on the cohort's curve, only where 5+ tokens are alive (lib/core/outlook.ts) */
    /* one launchpad only: plain counts (lib/core/outlook.ts); a token of an unsampled launchpad gets no outlook */
    outlook: curve && launchpadId && life.censored ? outlook(ageHours, curve.pairs, curve.aliveByHour) : null,
    sampleDays: surv?.days ?? null,
  };
}
