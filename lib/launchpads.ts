/**
 * Launchpads: display names and fixed series colours. The colours are the dataviz reference categorical palette,
 * one slot per launchpad and never reassigned (validated on our dark and light surfaces, 2 December 2026); they live
 * as CSS variables (--lp-*) so each theme has its own steps.
 */
export const LAUNCHPADS: Array<{ id: string; name: string; note?: string }> = [
  { id: "pump-fun", name: "pump.fun" },
  { id: "pumpswap", name: "PumpSwap", note: "graduated pump.fun" },
  { id: "meteora-dbc", name: "Meteora DBC" },
  { id: "bags-fm", name: "Bags" },
  { id: "raydium-launchlab", name: "Raydium LaunchLab" },
  { id: "letsbonk-fun", name: "LetsBonk" },
  { id: "moonit", name: "Moonit" },
];

export const launchpadName = (id: string) => (id === "all" ? "All launches (weighted)" : LAUNCHPADS.find((l) => l.id === id)?.name ?? id);
export const launchpadColor = (id: string) => `var(--lp-${id})`;
