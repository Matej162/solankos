/**
 * Token report v2 numbers (Matej, 9 December 2026): pure functions of CoinGecko on-chain responses, no estimates.
 * No imports: safe in the page, the server and the audit.
 */

/** Hourly volume summed over pools: [unix seconds of the hour, USD]. */
export type HourVolume = { t: number; v: number };

/**
 * Volume half-life: a least-squares line through ln(hourly volume) over the last 72 complete hours (all top pools
 * summed, the hour still running left out, only hours with trades). Shown only when the line slopes down and at least
 * 24 hours had trades; then the half-life is ln 2 / -slope, the time hourly volume takes to halve at that pace.
 */
export type HalfLife =
  | { kind: "halving"; hours: number; points: number; from: number; to: number }
  | { kind: "growing"; points: number; from: number; to: number }
  | { kind: "few"; points: number; from: number; to: number };
export const HALF_LIFE_WINDOW_H = 72;
export const HALF_LIFE_MIN_POINTS = 24;
export function volumeHalfLife(hours: HourVolume[], nowSeconds: number): HalfLife {
  const to = Math.floor(nowSeconds / 3600) * 3600; // start of the running hour: excluded
  const from = to - HALF_LIFE_WINDOW_H * 3600;
  const pts = hours.filter((p) => p.t >= from && p.t < to && p.v > 0);
  if (pts.length < HALF_LIFE_MIN_POINTS) return { kind: "few", points: pts.length, from, to };
  const xs = pts.map((p) => (p.t - from) / 3600), ys = pts.map((p) => Math.log(p.v));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const slope = sxx > 0 ? sxy / sxx : 0;
  if (slope >= 0) return { kind: "growing", points: pts.length, from, to };
  return { kind: "halving", hours: Math.LN2 / -slope, points: pts.length, from, to };
}

/** Hourly candles of several pools summed by hour ([t, open, high, low, close, volume] lists). */
export function sumHourly(lists: number[][][]): HourVolume[] {
  const by = new Map<number, number>();
  for (const list of lists) for (const c of list) by.set(c[0], (by.get(c[0]) ?? 0) + (c[5] ?? 0));
  return [...by.entries()].map(([t, v]) => ({ t, v })).sort((a, b) => a.t - b.t);
}

/** Buys, sells, buyers and sellers per window, summed over pools (a wallet active in two pools counts twice). */
export const FLOW_WINDOWS = ["m5", "h1", "h6", "h24"] as const;
export type Flow = Record<(typeof FLOW_WINDOWS)[number], { buys: number; sells: number; buyers: number; sellers: number }>;
type Tx = Partial<Record<string, { buys?: number; sells?: number; buyers?: number; sellers?: number }>>;
export function sumFlow(pools: Array<{ transactions?: Tx }>): Flow {
  const out = {} as Flow;
  for (const w of FLOW_WINDOWS) {
    out[w] = { buys: 0, sells: 0, buyers: 0, sellers: 0 };
    for (const p of pools) {
      const x = p.transactions?.[w];
      out[w].buys += Number(x?.buys ?? 0); out[w].sells += Number(x?.sells ?? 0);
      out[w].buyers += Number(x?.buyers ?? 0); out[w].sellers += Number(x?.sellers ?? 0);
    }
  }
  return out;
}

/**
 * Top traders (CoinGecko, by realized PnL): in profit = realized + unrealized PnL above 0; fully exited = no token
 * balance left (CoinGecko gives null or 0 for a wallet that sold all it bought). Holds = balance / tokens bought.
 */
export type Trader = { address: string; realized_pnl_usd?: string | null; unrealized_pnl_usd?: string | null; token_balance?: string | null; total_buy_token_amount?: string | null };
export function tradersSummary(list: Trader[]) {
  const pnl = (t: Trader) => Number(t.realized_pnl_usd ?? 0) + Number(t.unrealized_pnl_usd ?? 0);
  const exited = (t: Trader) => t.token_balance === null || t.token_balance === undefined || Number(t.token_balance) <= 0;
  return {
    n: list.length,
    inProfit: list.filter((t) => pnl(t) > 0).length,
    exited: list.filter(exited).length,
    rows: list.slice(0, 4).map((t) => {
      const bought = Number(t.total_buy_token_amount ?? 0);
      return { address: t.address, pnl: pnl(t), holds: exited(t) ? 0 : bought > 0 ? Math.min(1, Number(t.token_balance) / bought) : null };
    }),
  };
}

/** Peak and the current price against it: a negative share below the peak. */
export const fromPeak = (price: number, peak: number) => (peak > 0 ? price / peak - 1 : null);

/** A token price: 2 decimals from $1, 4 from $0.01, else 3 significant digits. */
export const priceText = (v: number) => (v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(4)}` : `$${v.toPrecision(3)}`);
