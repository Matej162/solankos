/**
 * Launchpads: display names and fixed series colours. The colours are the dataviz reference categorical palette,
 * one slot per launchpad and never reassigned (validated on our dark and light surfaces, 2 December 2026); they live
 * as CSS variables (--lp-*) so each theme has its own steps.
 */
/**
 * Logos: the CoinGecko image of each launchpad's platform token (PUMP for pump.fun and PumpSwap, RAY for Raydium
 * LaunchLab, MET for Meteora DBC, BONK for LetsBonk), read once on 7 December 2026 (one /coins/markets call) and kept in
 * public/logos, so no call per view. Bags and Moonit have no CoinGecko token there and keep their colour square.
 */
export const LAUNCHPADS: Array<{ id: string; name: string; note?: string; logo?: { src: string; token: string } }> = [
  { id: "pump-fun", name: "pump.fun", logo: { src: "/logos/pump.jpg", token: "PUMP" } },
  { id: "pumpswap", name: "PumpSwap", note: "graduated pump.fun", logo: { src: "/logos/pump.jpg", token: "PUMP" } },
  { id: "meteora-dbc", name: "Meteora DBC", logo: { src: "/logos/meteora.png", token: "MET" } },
  { id: "bags-fm", name: "Bags" },
  { id: "raydium-launchlab", name: "Raydium LaunchLab", logo: { src: "/logos/raydium.jpg", token: "RAY" } },
  { id: "letsbonk-fun", name: "LetsBonk", logo: { src: "/logos/bonk.jpg", token: "BONK" } },
  { id: "moonit", name: "Moonit" },
];

export const launchpadName = (id: string) => (id === "all" ? "All launches (weighted)" : LAUNCHPADS.find((l) => l.id === id)?.name ?? id);
export const launchpadColor = (id: string) => `var(--lp-${id})`;
export const launchpadLogo = (id: string) => LAUNCHPADS.find((l) => l.id === id)?.logo ?? null;
