import { per100, traitCompare, TRAIT_RULE, type TraitBand } from "./odds";

/**
 * Token report, "How tokens like this one did" (13 December 2026, Matej): one token's launch traits placed in the bands
 * Odds already measured, with no new computation. The band edges are those of scripts/pulse/cache.ts (traits, early) and
 * scripts/pulse/chasing.ts (CHASING_BANDS), written here again so the app does not import the pipeline. The mark follows
 * the Odds rule (traitCompare): ✓ the better band and ✗ the worse one only when the gap passes the rule; otherwise "·".
 */

export type Socials = "xweb" | "none" | "other";
/** As socialsOf in scripts/pulse/workspace.ts: an X handle or a website; none of website, X, Telegram, Discord; else other. */
export function socialsOf(info: { websites?: unknown; twitter_handle?: unknown; telegram_handle?: unknown; discord_url?: unknown }): Socials | null {
  if (info.websites === undefined && info.twitter_handle === undefined) return null;
  const sites = Array.isArray(info.websites) ? info.websites.filter((w) => typeof w === "string" && w) : [];
  if (sites.length || info.twitter_handle) return "xweb";
  return info.telegram_handle || info.discord_url ? "other" : "none";
}

export const gtBand = (v: number | null) => (v === null || v < -1 ? null : v < 40 ? "Under 40" : v < 70 ? "40–70" : "70 or higher");
export const devBand = (v: number | null, hasDeveloper: boolean) => (v === null ? null : hasDeveloper && v === 0 ? "0%" : v >= 1e-9 && v < 5.0001 ? "0–5%" : v >= 5.0001 ? "Over 5%" : null);
export const socialsBand = (s: Socials | null) => (s === "xweb" ? "Has X or website" : s === "none" ? "No socials" : null);
export const earlyBand = (t: number | null) => (t === null ? null : t <= 2 ? "0–2 min" : t <= 9 ? "3–9 min" : "10–15 min");
export const momentumBand = (r: number | null) => (r === null ? null : r < 1 ? "Under 1×" : r < 2 ? "1–2×" : r < 5 ? "2–5×" : "Over 5×");

/** Developer share on Odds names a pattern only when the shares rise or fall with the band order and every band has
 * TRAIT_RULE.minBestAlive tokens (devSentence in components/OddsTabs.tsx); otherwise "no clear pattern". */
export function devPatternClear(bands: TraitBand[]) {
  const shown = bands.filter((b) => b.n >= TRAIT_RULE.minBand);
  if (shown.length < 2 || Math.min(...shown.map((b) => b.k)) < TRAIT_RULE.minBestAlive) return false;
  const p = shown.map((b) => b.pct ?? 0);
  return p.every((v, i) => i === 0 || v > p[i - 1]) || p.every((v, i) => i === 0 || v < p[i - 1]);
}

export type Mark = "better" | "worse" | "none";
export type TraitRow = { id: string; name: string; value: string; band: string; share: string; outcome: string; other: { band: string; share: string } | null; mark: Mark; note?: string };

/**
 * One row: the token's band, its measured share, the other band of the comparison and the mark.
 *  - the token's band has fewer than TRAIT_RULE.minBand tokens on Odds: "·", the count only;
 *  - compare: the bands Odds compares (Early trading: the two ends; momentum: 2–5× against under 1×); a band outside them: "·";
 *  - "·" also when the gap does not pass the rule, or the trait shows no clear pattern on Odds.
 */
export function traitRow(o: { id: string; name: string; value: string; band: string | null; bands: TraitBand[]; compare?: string[]; outcome: string; label: (band: string) => string; clear?: boolean }): TraitRow | null {
  const b = o.band ? o.bands.find((x) => x.label === o.band) : undefined;
  if (!b) return null;
  const pair = o.compare ? o.bands.filter((x) => o.compare!.includes(x.label)) : o.bands;
  const c = traitCompare(pair, "ever");
  const counted = b.n >= TRAIT_RULE.minBand;
  const inPair = pair.includes(b);
  const ruled = counted && inPair && o.clear !== false && c.gap !== null && !!c.best && !!c.worst;
  const mark: Mark = ruled && b === c.best ? "better" : ruled && b === c.worst ? "worse" : "none";
  const otherBand = b === c.best ? c.worst : c.best;
  const other = otherBand && otherBand !== b && otherBand.n >= TRAIT_RULE.minBand ? { band: o.label(otherBand.label), share: per100(otherBand) } : null;
  const note = !counted ? `fewer than ${TRAIT_RULE.minBand} tokens in this group on Odds`
    : !inPair ? "Odds compares only the groups at either end"
      : o.clear === false ? "no clear pattern on Odds"
        : c.gap === null ? "no clear difference by the Odds rule" : undefined;
  return { id: o.id, name: o.name, value: o.value, band: o.label(b.label), share: counted ? per100(b) : `${b.k.toLocaleString("en-US")} of ${b.n.toLocaleString("en-US")}`, outcome: o.outcome, other, mark, note };
}
