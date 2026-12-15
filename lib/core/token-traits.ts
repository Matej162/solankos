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
export type TraitRow = { id: string; name: string; value: string; short: string; band: string; share: string; outcome: string; other: { band: string; share: string; tag: string } | null; mark: Mark; note?: string;
  /** read today, but Odds measured it at launch (GT Score, developer share after 24 h) */
  later?: string;
  /** what the trait is, with its Odds numbers, for the card's tooltip (GT Score, 14 December 2026) */
  about?: string;
  /** the token's group has fewer than TRAIT_RULE.minBand tokens on Odds: no share is shown (15 December 2026) */
  few?: boolean };

/**
 * One row: the token's band, its measured share, the other band of the comparison and the mark.
 *  - the token's band has fewer than TRAIT_RULE.minBand tokens on Odds: "·", the count only;
 *  - compare: the bands Odds compares (Early trading: the two ends; momentum: 2–5× against under 1×); a band outside them: "·";
 *  - "·" also when the gap does not pass the rule, or the trait shows no clear pattern on Odds.
 */
export function traitRow(o: { id: string; name: string; value: string; short?: string; band: string | null; bands: TraitBand[]; compare?: string[]; outcome: string; label: (band: string) => string; tag?: (band: string) => string; clear?: boolean; later?: string }): TraitRow | null {
  const b = o.band ? o.bands.find((x) => x.label === o.band) : undefined;
  if (!b) return null;
  const pair = o.compare ? o.bands.filter((x) => o.compare!.includes(x.label)) : o.bands;
  const c = traitCompare(pair, "ever");
  const counted = b.n >= TRAIT_RULE.minBand;
  const inPair = pair.includes(b);
  const ruled = counted && inPair && o.clear !== false && c.gap !== null && !!c.best && !!c.worst;
  const mark: Mark = ruled && b === c.best ? "better" : ruled && b === c.worst ? "worse" : "none";
  const otherBand = b === c.best ? c.worst : c.best;
  const other = otherBand && otherBand !== b && otherBand.n >= TRAIT_RULE.minBand ? { band: o.label(otherBand.label), share: per100(otherBand), tag: (o.tag ?? o.label)(otherBand.label) } : null;
  const note = !counted ? `fewer than ${TRAIT_RULE.minBand} tokens in this group on Odds`
    : !inPair ? "Odds compares only the groups at either end"
      : o.clear === false ? "no clear pattern on Odds"
        : c.gap === null ? "no clear difference by the Odds rule" : undefined;
  return { id: o.id, name: o.name, value: o.value, short: o.short ?? o.name, later: o.later, few: !counted, band: o.label(b.label), share: counted ? per100(b) : `${b.k.toLocaleString("en-US")} of ${b.n.toLocaleString("en-US")}`, outcome: o.outcome, other, mark, note };
}

/** The report's launch traits (lib/server/token.ts launchTraits), read from this report's own Token Info and minute candles. */
export type LaunchTraits = { gt: number | null; devShare: number | null; hasDeveloper: boolean; socials: Socials | null; early: number | null; momentum: number | null };
const MOM: Record<string, string> = { "Under 1×": "below its first trade", "1–2×": "up 1–2×", "2–5×": "already up 2–5×", "Over 5×": "already up over 5×" };
/**
 * "How tokens like this one did" (13 December 2026, moved here from the page so the page and lib/core/fate.ts share it):
 * one row per launch trait in the Odds bands of pump.fun tokens. Only traits Odds measures. GT Score and developer share
 * at any age (14 December 2026, Matej), after 24 h marked as today's (Odds measured them near launch; both change later);
 * socials, early trading and momentum are facts of its launch, shown whenever they can be read.
 */
const GT_TAG: Record<string, string> = { "Under 40": "under 40", "40–70": "at 40–70", "70 or higher": "at 70+" };
/** The GT Score card's tooltip (14 December 2026, Matej): what it is first, then the Odds bands that have
 * TRAIT_RULE.minBand tokens, best first. */
export function gtAbout(bands: TraitBand[]) {
  const shown = bands.filter((b) => b.n >= TRAIT_RULE.minBand).sort((a, b) => (b.pct ?? b.k / b.n * 100) - (a.pct ?? a.k / a.n * 100));
  const name = (l: string) => (l === "Under 40" ? "under 40" : l === "70 or higher" ? "70 or higher" : l);
  const nums = shown.length ? ` On pump.fun, tokens scoring ${name(shown[0].label)} at launch ever had a real market ${per100(shown[0])} times${shown.slice(1).map((b) => `; ${name(b.label)}, ${per100(b)}`).join("")}.` : "";
  return `GT Score is GeckoTerminal's 0–100 health score for a pool: liquidity, trading activity, how spread out the holders are, and safety checks (e.g. mint and freeze authority, honeypot). Higher looks healthier.${nums}`;
}
const DEV_TAG: Record<string, string> = { "0%": "holding nothing", "0–5%": "up to 5%", "Over 5%": "over 5%" };
const MOM_TAG: Record<string, string> = { "Under 1×": "below first trade", "1–2×": "up 1–2×", "2–5×": "up 2–5×", "Over 5×": "up over 5×" };
export function launchTraitRows(lt: LaunchTraits, ageHours: number, bandsOf: (id: string) => TraitBand[], chasingBands: TraitBand[] | null): TraitRow[] {
  const later = ageHours >= 24;
  return [
    lt.gt !== null ? withAbout(traitRow({ id: "gt", name: "GT Score", value: String(Math.round(lt.gt)), short: `GT Score ${Math.round(lt.gt)}`, band: gtBand(lt.gt), bands: bandsOf("gt"), outcome: "ever had a real market", label: (b) => `GT Score ${b === "Under 40" ? "under 40" : b === "70 or higher" ? "70 or higher" : b}`, tag: (b) => GT_TAG[b] ?? b, later: later ? "today's score; we measured at launch" : undefined }), gtAbout(bandsOf("gt"))) : null,
    traitRow({ id: "socials", name: "Socials", value: lt.socials === "xweb" ? "an X account or a website" : "no website, X, Telegram or Discord", short: lt.socials === "xweb" ? "Has X or website" : "No socials", band: socialsBand(lt.socials), bands: bandsOf("socials"), outcome: "ever had a real market", label: (b) => (b === "Has X or website" ? "with X or a website" : "with no socials"), tag: (b) => (b === "Has X or website" ? "with X or website" : "without") }),
    lt.early !== null ? traitRow({ id: "early", name: "Early trading", value: `traded in ${lt.early} of its first 15 minutes`, short: `Traded in ${lt.early} of first 15 min`, band: earlyBand(lt.early), bands: bandsOf("early"), compare: ["0–2 min", "10–15 min"], outcome: "were still trading a day later", label: (b) => `traded in ${b.replace(" min", "")} of the first 15 minutes`, tag: (b) => `at ${b}` }) : null,
    lt.devShare !== null ? traitRow({ id: "dev", name: "Developer share", value: lt.devShare === 0 ? "the developer holds nothing" : `the developer holds ${lt.devShare < 0.1 ? "under 0.1" : lt.devShare.toFixed(1)}%`, short: lt.devShare === 0 ? "Dev wallet holds nothing" : `Dev wallet holds ${lt.devShare < 0.1 ? "under 0.1" : lt.devShare.toFixed(1)}%`, band: devBand(lt.devShare, lt.hasDeveloper), bands: bandsOf("dev"), outcome: "ever had a real market", label: (b) => `developer held ${b === "Over 5%" ? "over 5%" : b === "0%" ? "nothing" : "up to 5%"}`, tag: (b) => DEV_TAG[b] ?? b, clear: devPatternClear(bandsOf("dev")), later: later ? "today's share; we measured at launch" : undefined }) : null,
    lt.momentum !== null && chasingBands ? traitRow({ id: "momentum", name: "Momentum", value: `at minutes 5–15 its price was ${lt.momentum.toFixed(1)}× its first trade`, short: `Momentum ${lt.momentum.toFixed(1)}× by minute 15`, band: momentumBand(lt.momentum), bands: chasingBands, compare: ["2–5×", "Under 1×"], outcome: "doubled again", label: (b) => MOM[b] ?? b, tag: (b) => MOM_TAG[b] ?? b }) : null,
  ].filter((x): x is TraitRow => x !== null);
}

const withAbout = (row: TraitRow | null, about: string) => (row ? { ...row, about } : null);
