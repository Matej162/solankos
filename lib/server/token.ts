import { lotteryEntry, lotteryMultiple } from "../core/odds";
import { curveHourAt, dayAfter, outlook, shareOf, type Share } from "../core/outlook";
import { DEFINITIONS, lifetime, tradedMinutes, type Minute } from "../core/survival-rules";
import { launchTraitRows, socialsOf, type LaunchTraits } from "../core/token-traits";
import { fate, type FateCurve } from "../core/fate";
import { liquidityByLaunchpad } from "../core/liquidity";
import type { TraitBand } from "../core/odds";
import { launchOf, poolsShowMarket } from "../core/pools";
import { fromPeak, holderShares, sumFlow, sumHourly, tradersSummary, volumeHalfLife, type Trader } from "../core/token-metrics";
import { cachedMemo, plainText } from "./db";
import { cg, cgBusy, cgFresh } from "./coingecko";
import type { Def } from "./overview";
import type { SurvivalData } from "./survival";

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
type Attr = Record<string, any>;

/** Per-IP limit for fresh live reads (14 December 2026, Matej: a judge checks many tokens): 60 per 10 minutes per server
 * instance. A report served from the 60 s report cache below is not counted. */
export const IP_LIMIT = 60;
const hits = new Map<string, number[]>();
export function allowReport(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => t > now - 600_000);
  if (list.length >= IP_LIMIT) return false;
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => t > now - 600_000)) hits.delete(k);
  return true;
}

/* The app's daily reserve (scripts/pulse/budget.ts appReservePerDay, 2,500): fresh reports stop at REPORT_CALLS_PER_DAY
 * CoinGecko calls per UTC day per server instance, so a higher per-IP limit cannot eat the reserve (the rest of the
 * reserve is for the other pages, cached by Next). Counted from each report's own call count. */
export const REPORT_CALLS_PER_DAY = 2_000;
let spent = { day: "", calls: 0 };
const today = () => new Date().toISOString().slice(0, 10);
const budgetLeft = () => (spent.day === today() ? spent.calls < REPORT_CALLS_PER_DAY : true);
function spend(calls: number) {
  if (spent.day !== today()) spent = { day: today(), calls: 0 };
  spent.calls += calls;
}

/* Whole reports (14 December 2026, Matej): the same token and definition within 60 s is served from here and not
 * counted against the per-IP limit. The last report of each token stays (up to 30 min) only to be shown, marked with its
 * time, when the limit is reached. An error is not kept. Per server instance. */
const REPORT_TTL = 60_000, LAST_KEEP = 30 * 60_000;
const reports = new Map<string, { at: number; value: Promise<TokenReport> }>();
export type ReportRead = { r: TokenReport; stale: { at: number; why: "ip" | "budget" } | null } | { limited: "ip" | "budget" };
export async function reportFor(address: string, def: Def, ip: string): Promise<ReportRead> {
  if (!B58.test(address)) return { r: await tokenReport(address, def), stale: null };
  const key = `${address}:${def}`;
  const now = Date.now();
  const hit = reports.get(key);
  if (hit && now - hit.at < REPORT_TTL) return { r: await hit.value, stale: null };
  const why = !budgetLeft() ? "budget" : !allowReport(ip) ? "ip" : null;
  if (why) return hit && now - hit.at < LAST_KEEP ? { r: await hit.value, stale: { at: hit.at, why } } : { limited: why };
  if (reports.size > 300) for (const [k, v] of reports) if (now - v.at >= LAST_KEEP) reports.delete(k);
  const value = tokenReport(address, def);
  reports.set(key, { at: now, value });
  /* a failed read leaves the last good report in place */
  const restore = () => { if (reports.get(key)?.value === value) { if (hit) reports.set(key, hit); else reports.delete(key); } };
  let r: TokenReport;
  try { r = await value; } catch (e) { restore(); spend(4); throw e; }
  spend("error" in r ? 4 : r.v2.calls);
  if ("error" in r) restore();
  return { r, stale: null };
}

/** A CoinGecko coin id (from Highlights or the movers table) to its Solana mint address. */
export async function mintFromCoin(id: string): Promise<string | null> {
  const coin = await cg<{ platforms?: Record<string, string>; detail_platforms?: Record<string, { contract_address?: string }> }>(`/coins/${encodeURIComponent(id)}`, { localization: false, tickers: false, market_data: false, community_data: false, developer_data: false }, 86_400);
  const mint = coin?.detail_platforms?.solana?.contract_address || coin?.platforms?.solana || null;
  return mint && B58.test(mint) ? mint : null;
}

async function minutesOf(pool: string, createdAt: number, maxPages: number, get: typeof cgFresh) {
  const minutes: Minute[] = [];
  let before: number | undefined;
  let complete = false;
  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string | number> = { aggregate: 1, limit: 1000, currency: "usd" };
    if (before) params.before_timestamp = before;
    const r = await get<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(`/onchain/networks/solana/pools/${pool}/ohlcv/minute`, params);
    const list = r?.data?.attributes?.ohlcv_list ?? [];
    for (const [t, open, high, , close, volume] of list) minutes.push({ t, volume: volume ?? 0, open, high, close });
    if (list.length < 1000) { complete = true; break; }
    before = Math.min(...list.map((c) => c[0]));
    if (before <= createdAt) { complete = true; break; }
  }
  return { minutes, complete };
}

/** Which of these tokens open as a report (14 December 2026, Matej: "Try one" offers only those): CoinGecko lists a
 * Solana pool where the token is the base token. One tokens/multi call for up to 30 addresses, kept 30 minutes. With
 * each, the trades and volume of its listed pools in the last hour (from the same answer), so an "alive" example still trades.
 * null when the call fails (the caller then shows its list unchecked). */
export async function openableTokens(addresses: string[]): Promise<Map<string, { hourTrades: number; hourVolume: number }> | null> {
  const list = [...new Set(addresses.filter((a) => B58.test(a)))].slice(0, 30);
  if (!list.length) return new Map();
  const r = await cg<{ data?: Array<{ attributes?: { address?: string } }>; included?: Array<{ type: string; attributes?: Attr; relationships?: Attr }> }>(`/onchain/networks/solana/tokens/multi/${list.join(",")}`, { include: "top_pools" }, 1800);
  if (!r?.data) return null;
  const ok = new Map<string, { hourTrades: number; hourVolume: number }>();
  for (const p of r.included ?? []) if (p.type === "pool") {
    const b = String(p.relationships?.base_token?.data?.id ?? "");
    if (!b.startsWith("solana_") || !list.includes(b.slice(7))) continue;
    const h1 = p.attributes?.transactions?.h1;
    const e = ok.get(b.slice(7)) ?? { hourTrades: 0, hourVolume: 0 };
    e.hourTrades += Number(h1?.buys ?? 0) + Number(h1?.sells ?? 0);
    e.hourVolume += Number(p.attributes?.volume_usd?.h1 ?? 0);
    ok.set(b.slice(7), e);
  }
  return ok;
}

export type TokenReport = Awaited<ReturnType<typeof tokenReport>>;

/** Everything about one token, live: identity, launch, status by the chosen definition, place on its launchpad's curve. */
export async function tokenReport(address: string, def: Def) {
  if (!B58.test(address)) return { error: "Not a Solana address (32–44 base58 characters)." } as const;
  /* every CoinGecko request of this report, counted (a reuse from the 60 s cache counts too: the worst case) */
  let calls = 0;
  const get: typeof cgFresh = (path, params) => { calls += 1; return cgFresh(path, params); };
  const [token, info, holdersChart, topTraders] = await Promise.all([
    get<{ data?: { attributes: Attr }; included?: Array<{ id: string; type: string; attributes: Attr; relationships?: Attr }> }>(`/onchain/networks/solana/tokens/${address}`, { include: "top_pools" }),
    get<{ data?: { attributes: Attr } }>(`/onchain/networks/solana/tokens/${address}/info`, {}),
    get<{ data?: { attributes?: { token_holders_list?: Array<[string, number]> } } }>(`/onchain/networks/solana/tokens/${address}/holders_chart`, { days: 30 }),
    get<{ data?: { attributes?: { traders?: Trader[] } } }>(`/onchain/networks/solana/tokens/${address}/top_traders`, { traders: 50, sort: "realized_pnl_usd_desc" }),
  ]);
  if (!token?.data) return { error: token === null && cgBusy() ? "CoinGecko is not answering right now (busy or rate-limited). Try again in a minute." : "CoinGecko has no on-chain data for this address on Solana." } as const;
  const t = token.data.attributes, i = info?.data?.attributes ?? {};
  /* Only pools where this token is the base token: in a pool where it is the quote, the candles price the other token. */
  const pools = (token.included ?? []).filter((x) => x.type === "pool" && String(x.relationships?.base_token?.data?.id ?? "") === `solana_${address}`).map((p) => ({
    address: String(p.attributes.address), name: String(p.attributes.name), dex: String(p.relationships?.dex?.data?.id ?? "?"),
    createdAt: Date.parse(p.attributes.pool_created_at) / 1000, reserve: Number(p.attributes.reserve_in_usd ?? 0),
    volume24: Number(p.attributes.volume_usd?.h24 ?? 0), tx24: Number(p.attributes.transactions?.h24?.buys ?? 0) + Number(p.attributes.transactions?.h24?.sells ?? 0),
    volume6: Number(p.attributes.volume_usd?.h6 ?? 0), change24: p.attributes.price_change_percentage?.h24 !== undefined && p.attributes.price_change_percentage?.h24 !== null ? Number(p.attributes.price_change_percentage.h24) : null,
    transactions: p.attributes.transactions as Record<string, { buys?: number; sells?: number; buyers?: number; sellers?: number }> | undefined,
  }));
  if (!pools.length) return { error: "CoinGecko lists no pool for this token: its pools may be gone, or, for a launch in the last few minutes, not indexed yet." } as const;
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
  /* Minute candles (status, peak since minutes 5–15): at most 3 pages. Launch not known: the main pool's last page only
   * (the status needs the last 24 h). Hourly candles (chart, half-life): the pools with at least 5% of the 24 h volume,
   * at most 2; the top one back 1,000 hours (its peak), the other 7 days. Listed on CoinGecko: its all-time high. */
  const minuteReads = !found.known ? [[main.address, 1]] as const : launch.address === main.address ? [[launch.address, 3]] as const : [[launch.address, 2], [main.address, 1]] as const;
  const volumeAll = pools.reduce((a, p) => a + p.volume24, 0);
  const hourPools = [...pools].sort((a, b) => b.volume24 - a.volume24).filter((p, k) => k === 0 || p.volume24 >= 0.05 * volumeAll).slice(0, 2);
  const coinId = (i.coingecko_coin_id as string) || (t.coingecko_coin_id as string) || null;
  const [reads, hourly, market] = await Promise.all([
    Promise.all(minuteReads.map(([p, pages]) => minutesOf(p, launch.createdAt, pages, get))),
    Promise.all(hourPools.map((p, k) => get<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(`/onchain/networks/solana/pools/${p.address}/ohlcv/hour`, { aggregate: 1, limit: k === 0 ? 1000 : 168, currency: "usd" }))),
    coinId ? get<Array<{ ath?: number | null; ath_date?: string | null; market_cap?: number | null; market_cap_rank?: number | null }>>("/coins/markets", { vs_currency: "usd", ids: coinId }) : Promise.resolve(null),
  ]);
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
  /* D's Life chart (14 December 2026, Matej: at most one more call, only in this state): a pump.fun graduate that is not
   * alive. Its clock here starts at graduation, so its bonding curve pool, when CoinGecko lists it, is read too: one page
   * of minute candles, launch to graduation. Its status stays the new pool's. */
  const curvePool = found.graduated && !life.censored ? pools.find((p) => p.dex === "pump-fun" && p.createdAt < launch.createdAt - 60) : undefined;
  const curveRead = curvePool ? await minutesOf(curvePool.address, curvePool.createdAt, 1, get) : null;

  /* Cohort: the launchpad of the launch pool, if we track it */
  const surv = await cachedMemo<SurvivalData>(`survival:${def}`);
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
    const kn = curve?.plain?.[curveHourAt(curve?.plain, Math.min(h, 168))];
    return kn && kn[0] >= 5 ? shareOf(kn[0], kn[1]) : null;
  };
  const cohortAtAge = at(ageHours);
  /* "Will it survive another day?" (13 December 2026, Matej): of the launchpad's tokens alive at A (the grid hour at its
   * age), how many were alive a day later. The curve's grid is hourly to 7 days (14 December 2026), so B is A + 24 h
   * for every A up to 6 days; the page names B.
   * Plain counts of one launchpad, as the outlook (lib/core/outlook.ts). */
  const dayFrom = curveHourAt(curve?.plain, ageHours), dayTo = dayAfter(curve?.pairs, dayFrom);
  const dayKn = curve && dayTo !== null ? curve.pairs?.[dayFrom]?.[dayTo] : undefined;
  const dayLater = curve && launchpadId ? { from: dayFrom, to: dayTo, aliveAtA: Number(curve.aliveByHour?.[dayFrom] ?? 0), k: dayKn?.[0] ?? null, n: dayKn?.[1] ?? null } : null;
  /* older than the curves, or no curve: the longest grid hour with tokens read that long (plain counts) */
  const plainAt = (plain: Record<string | number, [number, number]> | undefined) => { for (const h of [168, 144, 120, 96, 72, 48, 24]) { const kn = plain?.[h]; if (kn && kn[1] > 0) return { hours: h, k: kn[0], n: kn[1] }; } return null; };
  const beyond = { lastShown, own: curve ? plainAt(curve.plain) : null, all: plainAt(surv?.all?.plain) };
  /* the token's launch traits in the Odds bands (lib/core/token-traits.ts), from this report's own reads: Token Info and
   * the launch pool's minute candles (only when they reach back to launch), no extra call */
  const launchRead = found.known && !graduated && reads[0]?.complete;
  const firstTraded = launchRead ? minutes.filter((m) => m.volume > 0 && (m.open ?? 0) > 0).sort((a, b) => a.t - b.t)[0] : undefined;
  const start = Math.floor(launch.createdAt / 60) * 60;
  const entry = launchRead && ageHours >= 0.25 ? lotteryEntry(minutes, launch.createdAt) : null;
  const launchTraits = {
    gt: i.gt_score !== undefined && i.gt_score !== null ? Number(i.gt_score) : null,
    devShare: i.developer_holding_percentage !== undefined && i.developer_holding_percentage !== null ? Number(i.developer_holding_percentage) : null,
    hasDeveloper: !!i.developer_address,
    socials: info?.data ? socialsOf(i) : null,
    early: launchRead && ageHours >= 0.25 ? tradedMinutes(minutes, launch.createdAt) : null,
    /* entry price (VWAP of minutes 5–15) against the open of the first traded minute, which must fall in the first 2 minutes */
    momentum: entry !== null && firstTraded && firstTraded.t >= start && firstTraded.t < start + 120 ? entry / Number(firstTraded.open) : null,
  };
  const cohortAtDeath = !life.censored ? at(Math.max(1, life.hours)) : null;

  /* A graduate of any launchpad (13 December 2026, Token report v3): pump.fun as before (launchOf), and a token of
   * another launchpad whose Token Info says its curve completed and names the pool it moved to (Meteora DBC → DAMM v2
   * …). Its launch stays the launchpad pool: the curves follow it from there, its new pool included (lifetimes.ts). */
  const migrated = (details?.migrated_destination_pool_address as string | undefined) ?? null;
  const graduation = found.graduated
    ? { launchpad: "pump-fun", at: completedAt, newPool: found.known ? launch.address : migrated, newPoolDex: null as string | null, liquidity: null as number | null }
    : found.known && details?.completed && migrated ? { launchpad: launch.dex, at: completedAt, newPool: migrated, newPoolDex: null as string | null, liquidity: null as number | null } : null;
  if (graduation) {
    const np = pools.find((p) => p.address === graduation.newPool);
    graduation.liquidity = np?.reserve ?? null;
    graduation.newPoolDex = np?.dex ?? (graduation.launchpad === "pump-fun" ? "pumpswap" : null);
  }
  /* Token report v3: how full the bonding curve is (Token Info launchpad_details.graduation_percentage, already read) */
  /* only a share CoinGecko can mean (0–100 %): it sometimes gives a negative one for a curve that emptied */
  const filledRaw = details && !details.completed && details.graduation_percentage !== undefined && details.graduation_percentage !== null ? Number(details.graduation_percentage) : null;
  const curveFilled = filledRaw !== null && filledRaw >= 0 && filledRaw <= 100 ? filledRaw : null;
  /* The price chart's "Life" view (14 December 2026, Matej): a token under 7 days, and every dead or never-alive one,
   * from launch (a graduated pump.fun token: from graduation, its clock here) to now, or for a dead or never-alive token
   * to a little past its last trade. About 100–300 points: the minute candles already read, when they reach back to
   * launch, in 1, 5, 15, 30 or 60 min buckets; otherwise the top pool's hourly candles already read (1 h, 4 h, 1 day).
   * No call. A dead token carries the age it died (its last real trade by the definition). */
  const lastTraded = minutes.reduce((m, c) => (c.volume > 0 && c.t > m ? c.t : m), 0) || null;
  const lifeView = found.known && (ageHours < 168 || !life.censored) ? (() => {
    const curveMinutes = curveRead?.minutes ?? [];
    const start = curvePool && curveMinutes.length ? curvePool.createdAt : launch.createdAt;
    const over = !life.censored;
    const diedAt = over && life.everAlive ? launch.createdAt + life.hours * 3600 : null;
    const lastAt = Math.max(lastTraded ?? start, diedAt ?? start);
    const end = over ? Math.min(now, lastAt + Math.max(1800, (lastAt - start) * 0.25)) : now;
    const span = Math.max(60, end - start);
    const hourList = (hourly[0]?.data?.attributes?.ohlcv_list ?? []).map(([t, , , , close, volume]) => ({ t, close, volume: volume ?? 0 }));
    const fromMinutes = complete && minutes.length > 0;
    const curveSrc = curveMinutes.map((m) => ({ t: m.t, close: m.close ?? 0, volume: m.volume }));
    const src = [...curveSrc, ...(fromMinutes ? minutes.map((m) => ({ t: m.t, close: m.close ?? 0, volume: m.volume })) : hourList)];
    const sizes = fromMinutes ? [60, 300, 900, 1800, 3600] : [3600, 14_400, 86_400];
    const step = sizes.find((x) => span / x <= 300) ?? sizes.at(-1)!;
    const by = new Map<number, { t: number; close: number; volume: number; last: number }>();
    for (const m of src) {
      if (!(m.close > 0) || m.t < start - step || m.t > end) continue;
      const k = Math.floor(m.t / step) * step, e = by.get(k);
      if (!e) by.set(k, { t: k, close: m.close, volume: m.volume, last: m.t });
      else { e.volume += m.volume; if (m.t > e.last) { e.close = m.close; e.last = m.t; } }
    }
    /* ended: the life ends before now (the page says "to last trade"); decided here, not in the browser's clock */
    /* graduation on the Life chart (14 December 2026): a pump.fun graduate's life starts at graduation (its clock here);
     * another launchpad's graduate is read from its launch pool, so its graduation falls inside the life */
    const graduatedAt = graduated ? launch.createdAt : graduation && completedAt !== null && completedAt > start && completedAt < end ? completedAt : null;
    return { step, start, end, ended: end < now - 600, diedAt, graduatedAt, from: graduated && start === launch.createdAt ? "graduation" as const : "launch" as const, source: fromMinutes ? "minutes" as const : "hours" as const,
      points: [...by.values()].sort((x, y) => x.t - y.t).map(({ t, close, volume }) => ({ t, close, volume })) };
  })() : null;

  const report = {
    address, def,
    name: plainText(String(t.name ?? i.name ?? "")), symbol: plainText(String(t.symbol ?? i.symbol ?? "")), image: (i.image_url as string) ?? null,
    /* listed on CoinGecko (the coins/markets call above, no extra call): rank and market cap, for an established token */
    listing: coinId && market?.[0] ? { rank: market[0].market_cap_rank ?? null, marketCap: market[0].market_cap ?? null } : null,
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
    dayLater, beyond, launchTraits, curveFilled, lifeView,
    /* graduated pump.fun token, with or without CoinGecko's graduation time (the page's graduate sentence) */
    wasGraduated: found.graduated,
    v2: (() => {
      const lists = hourly.map((h) => h?.data?.attributes?.ohlcv_list ?? []);
      const top = [...(lists[0] ?? [])].sort((a, b) => a[0] - b[0]);
      const summed = sumHourly(lists);
      const weekFrom = Math.floor(now / 3600) * 3600 - 168 * 3600;
      const volByHour = new Map(summed.map((h) => [h.t, h.v]));
      const halfLife = volumeHalfLife(summed, now);
      const price = t.price_usd ? Number(t.price_usd) : null;
      /* peak: CoinGecko's all-time high when listed; otherwise the highest hourly close of the top pool we can read */
      const ath = market?.[0]?.ath ?? null;
      const closes = top.filter((c) => c[4] > 0);
      const best = closes.reduce<number[] | null>((a, c) => (!a || c[4] > a[4] ? c : a), null);
      const sinceLaunch = found.known && closes.length > 0 && closes[0][0] <= launch.createdAt + 3600;
      const peak = ath && market?.[0]?.ath_date ? { price: ath, at: Date.parse(market[0].ath_date) / 1000, source: "ath" as const }
        : best ? { price: best[4], at: best[0], source: (sinceLaunch ? "launch" : "hourly") as "launch" | "hourly", fromAt: closes[0][0] } : null;
      const holders = i.holders as { count?: number; distribution_percentage?: Record<string, string> } | undefined;
      const chart = holdersChart?.data?.attributes?.token_holders_list ?? [];
      const dist = holders?.distribution_percentage;
      return {
        calls,
        change24: main.change24,
        flow: sumFlow(pools),
        halfLife,
        /* any trade in the last 72 h (hourly candles of the top pools, the running hour included) */
        traded72: summed.some((h) => h.t >= now - 72 * 3600 && h.v > 0),
        week: top.filter((c) => c[0] >= weekFrom).map((c) => ({ t: c[0], close: c[4], volume: volByHour.get(c[0]) ?? c[5] })),
        /* 30D on the chart: the top pool's hourly candles we already have (up to 1,000 h), in 4 h buckets; no call */
        month: (() => {
          const by = new Map<number, { t: number; close: number; volume: number; last: number }>();
          for (const c of top.filter((x) => x[0] >= now - 30 * 86_400)) {
            const b = Math.floor(c[0] / 14_400) * 14_400, e = by.get(b);
            if (!e) by.set(b, { t: b, close: c[4], volume: c[5], last: c[0] });
            else { e.volume += c[5]; if (c[0] > e.last) { e.close = c[4]; e.last = c[0]; } }
          }
          return [...by.values()].sort((a, b) => a.t - b.t).map(({ t, close, volume }) => ({ t, close, volume }));
        })(),
        topPool: hourPools[0]?.address ?? null,
        hourPools: hourPools.map((p) => p.name),
        peak: peak && price ? { ...peak, fromPeak: fromPeak(price, peak.price) } : null,
        holders: holders?.count ? {
          count: Number(holders.count),
          chart: chart.map(([d, n]) => ({ t: Date.parse(d) / 1000, n: Number(n) })),
          dist: holderShares(dist),
        } : null,
        mint: i.mint_authority ?? null, freeze: i.freeze_authority ?? null,
        /* CoinGecko's total, unless it is below the largest single pool it lists (seen on 14 December 2026): then the sum
         * of the listed pools, and the page says so */
        ...(() => {
          const listed = pools.reduce((a, p) => a + p.reserve, 0), largest = Math.max(0, ...pools.map((p) => p.reserve));
          const total = t.total_reserve_in_usd ? Number(t.total_reserve_in_usd) : null;
          return total !== null && total >= largest ? { liquidity: total, liquidityFrom: "total" as const } : { liquidity: listed, liquidityFrom: total === null ? "pools" as const : "poolsOverTotal" as const, liquidityTotal: total };
        })(),
        traders: topTraders?.data?.attributes?.traders?.length ? tradersSummary(topTraders.data.attributes.traders) : null,
      };
    })(),
  };

  /* fate (lib/core/fate.ts): the cache's Odds and Graduation theater, no CoinGecko call */
  const [odds, league] = await Promise.all([
    cachedMemo<{ traits?: { traits: Array<{ id: string; bands: TraitBand[] }> }; chasing?: { bands: TraitBand[] }; lottery?: Array<{ launchpads: string[]; after?: { measured: number; reached: Array<{ multiple: number; k: number; n: number }> } }> }>(`odds:${def}`),
    cachedMemo<{ dots: Array<{ launchpad: string; dex: string | null; reserve: number | null }>; rows?: Array<{ launchpad: string; graduated: { k: number; n: number; share?: number } | null }> }>(`league:${def}`),
  ]);
  const fateLaunchpad = graduation?.launchpad ?? (found.known ? launch.dex : null);
  /* a graduate's age from its launchpad launch: a pump.fun graduate's clock here starts at graduation, so its pump.fun
   * pool's time (when CoinGecko lists it and gives it a time before graduation); another launchpad's: its launch pool */
  const pumpPool = found.graduated ? pools.find((p) => p.dex === "pump-fun") : undefined;
  const launchAgeHours = !graduation ? null : found.graduated ? (pumpPool && pumpPool.createdAt < launch.createdAt - 60 ? (now - pumpPool.createdAt) / 3600 : null) : ageHours;
  const lpCurve = fateLaunchpad ? (surv?.curves.find((c) => c.launchpad === fateLaunchpad) as FateCurve | undefined) ?? null : null;
  const bandsOf = (id: string) => odds?.traits?.traits.find((t) => t.id === id)?.bands ?? [];
  const v = report.v2;
  return {
    ...report,
    fate: fate({
      launch: { known: found.known, launchpad: found.known ? launch.dex : null, createdAt: launch.createdAt, ageHours, oldestAt, launchAgeHours },
      coinPage: !!coinId,
      status: { alive: life.censored, everAlive: life.everAlive, lifetimeHours: life.hours },
      graduation,
      curve: graduation || launchpadId ? lpCurve : null,
      allPlain: surv?.all?.plain ?? null,
      /* every launchpad (14 December 2026): Odds measured the traits on pump.fun tokens, the card says so for others */
      traits: odds?.traits ? launchTraitRows(launchTraits as LaunchTraits, launchAgeHours ?? ageHours, bandsOf, odds.chasing?.bands ?? null) : [],
      traitsLaunchpad: "pump-fun",
      signals: { halfLife: v.halfLife, holders: v.holders?.chart ?? [], flow24: v.flow.h24, traders: v.traders ? { n: v.traders.n, exited: v.traders.exited } : null },
      graduates: fateLaunchpad && league?.dots ? liquidityByLaunchpad(league.dots)[fateLaunchpad] ?? null : null,
      graduatedOf: fateLaunchpad ? league?.rows?.find((r) => r.launchpad === fateLaunchpad)?.graduated ?? null : null,
      afterGraduation: fateLaunchpad ? odds?.lottery?.find((l) => l.launchpads.length === 1 && l.launchpads[0] === fateLaunchpad)?.after ?? null : null,
    }),
  };
}
