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
