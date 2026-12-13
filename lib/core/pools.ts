/** Dollar stablecoin symbols: a pool whose two tokens are both stablecoins (USDT / USDC, USDT / USDT) is a swap
 * venue, not a market story, and is left out of both pool tables (Matej, 7 December 2026). Read from the pool name
 * ("USDT / USDC 0.01%": the fee after the symbol is dropped). */
const STABLES = new Set(["USDT", "USDC", "USDS", "USDE", "USDG", "PYUSD", "FDUSD", "DAI", "USD1", "USDH", "USX", "UXD", "USDY", "USDP", "TUSD", "AUSD", "USDB"]);
/* Look-alike letters (Cyrillic, Greek, Armenian, Cherokee) folded to Latin first: on 7 December 2026 the highest-volume
 * "USDT / USDT" pool was "ՍЅᎠТ / ՍЅᎠТ", a copycat pair with a 24 h change of about +9.5e13%. */
const LOOKALIKE: Record<string, string> = {
  "Ս": "U", "Ꮜ": "U", "Ѕ": "S", "Ꮪ": "S", "Տ": "S", "Ꭰ": "D", "Т": "T", "Ꭲ": "T", "Τ": "T", "С": "C", "Ꮯ": "C", "Ϲ": "C",
  "Е": "E", "Ꭼ": "E", "Ε": "E", "Р": "P", "Ρ": "P", "Ꮲ": "P", "А": "A", "Α": "A", "Ꭺ": "A", "В": "B", "Β": "B", "Ᏼ": "B",
  "Н": "H", "Η": "H", "Ꮋ": "H", "Х": "X", "Χ": "X", "Υ": "Y", "Ү": "Y", "І": "I", "Ι": "I", "Ꮐ": "G", "Ꮩ": "V",
};
const fold = (s: string) => [...s.normalize("NFKC").toUpperCase()].map((c) => LOOKALIKE[c] ?? c).join("");
export const isStablePair = (name: string) => {
  const sides = name.split(" / ").map((x) => fold(x.trim().split(/\s+/)[0] ?? ""));
  return sides.length === 2 && sides.every((x) => STABLES.has(x));
};

/**
 * A real market by the token's own pools (Matej, 8 December 2026): in the last 24 h at least the definition's volume and
 * as many trades as it needs traded minutes, and in the last 6 h at least the hourly pace (1/24 of the daily bar), the
 * same 6 h allowance as "alive at read". A token that meets it on any of its top pools is never "Dead": candles that end
 * earlier are an incomplete or out-of-date read, not a death.
 */
export type PoolDay = { volume24: number; tx24: number; volume6: number };
export const poolsShowMarket = (pools: PoolDay[], d: { minVolumeUsd: number; minTrades: number }) =>
  pools.some((p) => p.volume24 >= d.minVolumeUsd && p.tx24 >= d.minTrades && p.volume6 >= d.minVolumeUsd / 24);

/** CoinGecko DEX ids as people write them (8 December 2026); an unknown id is shown with its words capitalised. */
const DEX: Record<string, string> = {
  "pump-fun": "pump.fun", pumpswap: "PumpSwap", raydium: "Raydium", "raydium-clmm": "Raydium CLMM", "raydium-cp-swap": "Raydium CPMM",
  "raydium-launchlab": "Raydium LaunchLab", meteora: "Meteora", "meteora-damm-v2": "Meteora DAMM v2", "meteora-dbc": "Meteora DBC",
  orca: "Orca", "letsbonk-fun": "LetsBonk", "bags-fm": "Bags", moonit: "Moonit", lifinity: "Lifinity", phoenix: "Phoenix", fluxbeam: "FluxBeam",
};
export const dexName = (id: string) => DEX[id] ?? id.split("-").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");

/** DEX ids of the launchpads we sample (bonding curves; lib/launchpads.ts): a token's first pool there is its launch. */
export const LAUNCHPAD_DEXES = new Set(["pump-fun", "letsbonk-fun", "raydium-launchlab", "meteora-dbc", "bags-fm", "moonit"]);

/**
 * A token's launch from its top pools (Matej, 8 December 2026). Known only when it can be shown:
 * - not graduated: the oldest top pool is a launchpad's (pump.fun, LetsBonk, ...), so that pool is the launch;
 * - a graduated pump.fun token (a PumpSwap pool, and a pump.fun pool or a "pump" mint): only with CoinGecko's graduation
 *   time (launchpad_details.completed_at); the PumpSwap pool's date alone is not enough (an early graduate moved to
 *   Raydium first, and many old pools carry a 1 May 2026 re-index date).
 * Otherwise the launch pool is not among the top pools (BONK, WIF, TRUMP, neet): `known` is false, `pool` the oldest
 * top pool, and the page shows no age.
 */
type LaunchPool = { address: string; dex: string; createdAt: number };
/* A launchpad pool created at most this long after the oldest top pool is still the launch (13 December 2026, MUMU):
 * CoinGecko can give a token's pools the same creation second (a Meteora DBC token that graduated at once had its DBC,
 * DAMM v2 and PumpSwap pools all at 12:23:50), and the list order then decided. A launchpad pool is where the token was
 * made, so a graduation or later pool never comes before it; only an indexing tie can. */
export const LAUNCH_TIE_SECONDS = 900;
export function launchOf<P extends LaunchPool>(pools: P[], address: string, completedAt: number | null, migratedPool: string | null = null) {
  const earliest = (list: P[]) => list.reduce((a, b) => (b.createdAt < a.createdAt ? b : a));
  const first = earliest(pools);
  const pads = pools.filter((p) => LAUNCHPAD_DEXES.has(p.dex) && p.createdAt <= first.createdAt + LAUNCH_TIE_SECONDS);
  const oldest = pads.length ? earliest(pads) : first;
  const swaps = pools.filter((p) => p.dex === "pumpswap");
  const graduated = swaps.length > 0 && (oldest.dex === "pump-fun" || address.endsWith("pump"));
  if (graduated) {
    if (completedAt === null) return { known: false, graduated: true, pool: oldest, at: oldest.createdAt };
    return { known: true, graduated: true, pool: swaps.find((p) => p.address === migratedPool) ?? earliest(swaps), at: completedAt };
  }
  return { known: LAUNCHPAD_DEXES.has(oldest.dex), graduated: false, pool: oldest, at: oldest.createdAt };
}
