"use client";
import { LaunchpadMark } from "@/components/LaunchpadMark";
import { Fragment, useState } from "react";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { GT_SCORE_TEXT, lotteryText, lotteryTip, noGapText, traitCompare, traitOneBand, gapText, TRAIT_RULE, type TraitBand, type TraitOutcome } from "@/lib/core/odds";
import { Info, Tooltip } from "@/components/Tooltip";
import { fmtLiquidity } from "@/lib/core/liquidity";
import { defLabel } from "@/lib/core/survival-rules";

/*
 * Odds page parts after Design's "SP Odds" (6 December 2026): the look is Design's, every number and rule ours.
 */

export type Reach = { multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null; oneInHigh: number | null };
export type LotteryRow = { launchpads: string[]; weighted?: boolean; nEff?: number; pools: number; priced: number; noBaseline: number; mixedEntry?: number; measured: number; reached: Reach[]; after?: { measured: number; nEff?: number; reached: Reach[] } };
export type PoolLiquidity = Record<string, { median: number | null; known: number; unknown: number }>;
export type Band = TraitBand & { low: number; high: number; low24?: number; high24?: number };
export type Traits = { launchpads?: string[]; weighted?: boolean; eligible: number; overall: Band; traits: Array<{ id: string; label: string; bands: Band[]; since?: string; fixed?: "ever" | "day"; overall?: Band; eligible?: number }> };

const big = (v: number) => Math.round(v).toLocaleString("en-US");
/* a share in percent: two decimals under 1 %, one under 10 %, whole from 10 % */
const pc = (v: number) => (v === 0 ? `${v.toFixed(0)}%` : v < 0.995 ? `${v.toFixed(2)}%` : v < 9.95 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);

/* the level's colour (Design): 2× green, 10× teal, 100× and 1,000× grey-blue */
const LEVEL: Record<number, string> = { 2: "var(--odds-2)", 10: "var(--odds-10)", 100: "var(--odds-100)", 1000: "var(--odds-100)" };

/**
 * What a ladder cell shows (the table on a wide screen, the cards on a phone share it). 13 December 2026 (Matej): one
 * notation in every cell: on top "1 in N" from 5 tokens, else "k of n", "none of n" at 0 (lotteryText); below always
 * "k of n"; the interval and "at best 1 in N" only in the tooltip.
 */
function cellOf(r: Reach, weighted: boolean) {
  const c = lotteryText(r, true);
  if (c.kind === "empty") return { kind: "empty", main: "–", sub: "", tip: "No measured tokens yet.", style: undefined };
  return { kind: c.kind, main: c.main, sub: `${big(r.k)} of ${big(r.n)}`, tip: lotteryTip(r, weighted), style: c.kind === "none" ? undefined : { background: `color-mix(in oklch, ${LEVEL[r.multiple]} ${c.kind === "point" ? 100 : 45}%, transparent)` } };
}

function Cell({ r, weighted }: { r: Reach; weighted: boolean }) {
  const c = cellOf(r, weighted);
  return <td className="od-cell" data-kind={c.kind} style={c.style}><Tooltip text={c.tip}><b tabIndex={0}>{c.main}</b></Tooltip>{c.sub && <span className="mono">{c.sub}</span>}</td>;
}

/** A phone's ladder (9 December 2026): one card per launchpad, a row per level, "after graduation" as a card inside. */
function LadderCard({ title, mark, n, reached, weighted, sub, empty, few }: { title: React.ReactNode; mark?: React.ReactNode; n: string; reached: Reach[]; weighted: boolean; sub?: React.ReactNode; empty?: string; few?: boolean }) {
  return (
    <div className="od-card" data-few={few || undefined}>
      <div className="od-card-head">{mark}<b>{title}</b><Info text={n} />{empty ? <span className="od-card-empty">{empty}</span> : few ? <span className="od-card-empty">too few measured yet</span> : null}</div>
      {!empty && reached.map((r) => {
        const c = cellOf(r, weighted);
        return (
          <div key={r.multiple} className="od-card-row">
            <span className="od-card-level">{`${r.multiple.toLocaleString("en-US")}×`}</span>
            <span className="od-cell od-card-cell" data-kind={c.kind} style={c.style}><Tooltip text={c.tip}><b tabIndex={0}>{c.main}</b></Tooltip>{c.sub && <span className="mono">{c.sub}</span>}</span>
          </div>
        );
      })}
      {sub}
    </div>
  );
}

const EMPTY_POOLS = ["meteora-dbc", "bags-fm"];
/* "after graduation" with fewer graduates is one line, not four cells of "none of 2" (Matej, 9 December 2026) */
const MIN_AFTER = 10;
/* a launchpad row with fewer measured tokens is dimmed, "too few measured yet" (15 December 2026; Moonit had 1) */
const MIN_MEASURED = 30;

/** The ladder: one row per launchpad (unweighted), "All launches" weighted first. */
export function Ladder({ rows, head, lead, leadInfo, liquidity = {} }: { rows: LotteryRow[]; head: React.ReactNode; lead: string; leadInfo?: string; liquidity?: PoolLiquidity }) {
  const levels = rows[0].reached.map((r) => r.multiple);
  return (
    <div className="dz-block">
      <div className="dz-block-head">
        {head}
      </div>
      <p className="dz-lead">{lead}{leadInfo && <Info text={leadInfo} />}</p>
      <div className="od-table" style={{ overflowX: "auto" }}>
        <table className="od-ladder">
          <thead><tr><th>Launchpad</th>{levels.map((m) => <th key={m}>{`${m.toLocaleString("en-US")}×`}</th>)}</tr></thead>
          <tbody>
            {rows.map((l) => {
              const all = l.launchpads.length > 1;
              /* "nearly empty" only where it holds (Matej): Meteora DBC and Bags */
              const liq = all || !EMPTY_POOLS.includes(l.launchpads[0]) ? undefined : liquidity[l.launchpads[0]];
              const after = l.after && l.after.measured > 0 ? l.after : null;
              const few = l.measured > 0 && l.measured < MIN_MEASURED;
              return (
                <Fragment key={l.launchpads.join()}>
                  <tr data-few={few || undefined}>
                    <td className="od-name">
                      <LaunchpadMark id={all ? "all" : l.launchpads[0]} />
                      <span>
                        <b>{all ? "All launches (weighted)" : launchpadName(l.launchpads[0])}</b>
                        <span className="mono">{`n=${big(l.measured)} measured of ${big(l.priced)}${few ? " · too few measured yet" : ""}`}<Info text={`Base: of the ${big(l.priced)} sampled launches with minute prices (fewer than all launches on Survival), ${big(l.measured)} traded in minutes 5–15, which sets the entry price these odds start from.${l.mixedEntry ? ` ${big(l.mixedEntry)} tokens graduated during minutes 4–15, so their entry price mixes the launch curve and the new pool; they are left out.` : ""}`} /></span>
                      </span>
                    </td>
                    {l.measured > 0 ? l.reached.map((r) => <Cell key={r.multiple} r={r} weighted={all} />) : <td colSpan={levels.length} className="od-line">no measured tokens yet</td>}
                  </tr>
                  {after && (
                    <tr data-after>
                      <td className="od-name od-sub">
                        <span>
                          <span className="od-sub-label">after graduation{liq && liq.median !== null ? <Info text={`New pools are nearly empty (median liquidity ${fmtLiquidity(liq.median)}, n=${big(liq.known)} graduates with a known liquidity${liq.unknown ? `; ${big(liq.unknown)} never read, left out` : ""}), so these peaks can rarely be sold.`} /> : null}</span>
                          <span className="mono">{`n=${big(after.measured)} graduates · base: first price on the new pool`}</span>
                        </span>
                      </td>
                      {after.measured >= MIN_AFTER ? after.reached.map((r) => <Cell key={r.multiple} r={r} weighted={false} />) : <td colSpan={levels.length} className="od-line">{`too few graduates yet (${big(after.measured)}; a row needs ${MIN_AFTER})`}</td>}
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="od-cards">
        {rows.map((l) => {
          const all = l.launchpads.length > 1;
          const liq = all || !EMPTY_POOLS.includes(l.launchpads[0]) ? undefined : liquidity[l.launchpads[0]];
          const after = l.after && l.after.measured > 0 ? l.after : null;
          const n = `n=${big(l.measured)} measured of ${big(l.priced)}${l.mixedEntry ? ` · ${big(l.mixedEntry)} left out: they graduated during minutes 4–15, so their entry price mixes the launch curve and the new pool` : ""}`;
          return (
            <LadderCard key={l.launchpads.join()} weighted={all} reached={l.reached} n={n} empty={l.measured > 0 ? undefined : "no measured tokens yet"} few={l.measured > 0 && l.measured < MIN_MEASURED}
              mark={<LaunchpadMark id={all ? "all" : l.launchpads[0]} />} title={all ? "All launches (weighted)" : launchpadName(l.launchpads[0])}
              sub={after ? <LadderCard weighted={false} reached={after.reached} title="after graduation" empty={after.measured >= MIN_AFTER ? undefined : `too few graduates yet (${big(after.measured)})`}
                n={`n=${big(after.measured)} graduates · base: first price on the new pool${liq && liq.median !== null ? ` · new pools are nearly empty (median liquidity ${fmtLiquidity(liq.median)}, n=${big(liq.known)} graduates with a known liquidity), so these peaks can rarely be sold` : ""}`} /> : undefined} />
          );
        })}
      </div>
    </div>
  );
}


const PHRASE: Record<string, Record<string, string>> = {
  socials: { "Has X or website": "an X account or a website", "No socials": "no website, X, Telegram or Discord" },
  dev: { "0%": "a developer wallet holding 0%", "0–5%": "a developer wallet holding up to 5%", "Over 5%": "a developer wallet holding over 5%" },
  gt: { "Under 40": "a GT Score under 40", "40–70": "a GT Score of 40–70", "70 or higher": "a GT Score of 70 or higher" },
  early: { "0–2 min": "trades in 0–2 of their first 15 minutes", "3–9 min": "trades in 3–9 of their first 15 minutes", "10–15 min": "trades in 10–15 of their first 15 minutes" },
};
type Shown = TraitOutcome | "day";
const OUT: Record<Shown, string> = { ever: "ever alive", alive24: "alive at 24 h", day: "alive a day later" };
type Trait = Traits["traits"][number];
/* A trait with a fixed outcome (Early trading: alive a day later; Socials: ever alive) ignores the switch. Its numbers
 * are read from k/pct (Early trading stores the same numbers in k24/pct24). */
const shownOf = (tr: Trait, outcome: TraitOutcome): Shown => tr.fixed ?? outcome;
const readOf = (tr: Trait, outcome: TraitOutcome): TraitOutcome => (tr.fixed ? "ever" : outcome);

/** The strongest valid "× gap" of one set of traits, or null (the rule in lib/core/odds.ts); each trait by its own outcome. */
export function strongest(t: Traits, outcome: TraitOutcome) {
  let top: { id: string; label: string; shown: Shown; c: ReturnType<typeof traitCompare> } | null = null;
  for (const tr of t.traits) {
    if (traitOneBand(tr.bands)) continue;
    const c = traitCompare(tr.bands, readOf(tr, outcome));
    if (c.gap !== null && (!top || c.gap > top.c.gap!)) top = { id: tr.id, label: tr.label, shown: shownOf(tr, outcome), c };
  }
  return top;
}
/* 24 h needs one switchable trait whose best shown band has MIN_BEST_ALIVE tokens alive at 24 h */
const can24 = (t: Traits) => t.traits.some((tr) => !tr.fixed && !traitOneBand(tr.bands) && traitCompare(tr.bands, "alive24").shown.length >= 2 && traitCompare(tr.bands, "alive24").bestAlive >= TRAIT_RULE.minBestAlive);

export function insightText(t: Traits, outcome: TraitOutcome, who: string) {
  const s = strongest(t, outcome);
  if (!s) return `No trait shows a clear difference yet: a band needs ${TRAIT_RULE.minBand} tokens and the better one ${TRAIT_RULE.minBestAlive} ${OUT[outcome]}.`;
  const { best, worst, gap } = s.c;
  const o = s.shown === "alive24" ? "alive24" : "ever";
  const k = (b: Band | TraitBand) => (o === "ever" ? b.k : b.k24 ?? 0), p = (b: Band | TraitBand) => (o === "ever" ? b.pct : b.pct24) ?? 0;
  return `${who} tokens with ${PHRASE[s.id]?.[best!.label] ?? best!.label} were ${OUT[s.shown]} ${gapText(gap!)} as often as those with ${PHRASE[s.id]?.[worst!.label] ?? worst!.label}: ${big(k(best!))} of ${big(best!.n)} (${pc(p(best!))}) against ${big(k(worst!))} of ${big(worst!.n)} (${pc(p(worst!))}).`;
}

const NOTE: Record<string, (tr: Trait) => string> = {
  gt: () => GT_SCORE_TEXT,
  socials: (tr) => `Links listed in CoinGecko Token Info when the token was captured: a website or an X account, against none of website, X, Telegram and Discord. Tokens with only Telegram or only Discord are in neither band. Stored from the capture of ${tr.since ?? "7 Dec"} on; earlier tokens are not filled in, because Token Info read now is not the state at launch. Outcome: ever alive.`,
  early: () => "Minutes with at least one trade among the first 15 after launch, from the minute chart. Outcome: alive a day later, a real market at 25 h after launch or later. Its 24-hour window then starts after the first hour, so the first 15 minutes are not part of it and early volume cannot count twice. Tokens read at least 25 h after launch.",
};

function TraitGrid({ t, outcome, who }: { t: Traits; outcome: TraitOutcome; who: string }) {
  const avgOf = (tr: Trait) => { const o = readOf(tr, outcome), b = tr.overall ?? t.overall; return (o === "ever" ? b.pct : b.pct24) ?? 0; };
  const pctOf = (tr: Trait, b: TraitBand) => (readOf(tr, outcome) === "ever" ? b.pct : b.pct24) ?? 0;
  const kOf = (tr: Trait, b: TraitBand) => (readOf(tr, outcome) === "ever" ? b.k : b.k24 ?? 0);
  /* one scale for every bar in the card, so bars compare across traits */
  const max = Math.max(...t.traits.map(avgOf), ...t.traits.flatMap((tr) => traitCompare(tr.bands, readOf(tr, outcome)).shown.map((b) => pctOf(tr, b))), 0.1) * 1.08;
  return (
    <div className="od-traits">
      {t.traits.map((tr) => {
        const only = traitOneBand(tr.bands);
        const c = traitCompare(tr.bands, readOf(tr, outcome));
        const pair = c.worst ? [c.best!, c.worst] : c.best ? [c.best] : [];
        const fewInWorst = noGapText(c, big);
        const hidden = tr.bands.filter((b) => b.n > 0 && b.n < TRAIT_RULE.minBand);
        const avg = avgOf(tr);
        /* bands not drawn go into the "i" (9 December 2026), not as mono lines under the bars */
        const more = only ? "" : [
          hidden.length ? `${hidden.map((b) => `${b.label} (n=${big(b.n)})`).join(", ")}: under ${TRAIT_RULE.minBand} tokens, not shown.` : "",
          c.shown.length > 2 ? `Middle band: ${c.shown.filter((b) => b !== c.best && b !== c.worst).map((b) => `${b.label} ${pc(pctOf(tr, b))} (n=${big(b.n)})`).join(", ")}.` : "",
        ].filter(Boolean).join(" ");
        const note = [NOTE[tr.id]?.(tr) ?? "", more].filter(Boolean).join(" ");
        return (
          <div className="od-trait" key={tr.id} data-trait={tr.id}>
            <div className="od-trait-head">
              <b>{tr.label}</b>
              {note && <Info text={note} />}
              {!only && <span className="mono od-gap" data-on={c.gap !== null || undefined}>{c.gap !== null ? `${gapText(c.gap)} gap` : fewInWorst ? fewInWorst : `no clear difference yet${tr.since && c.gap === null ? ` · collecting since ${tr.since}` : ""}`}</span>}
            </div>
            <span className="mono od-out" data-fixed={tr.fixed ? true : undefined}>{`${OUT[shownOf(tr, outcome)]}${tr.fixed ? " · own outcome" : ""}${tr.overall ? ` · avg ${pc(avg)}, n=${big(tr.overall.n)}` : ""}`}</span>
            {only ? (
              <p className="od-one">{`At launch almost every ${who} token has ${PHRASE[tr.id]?.[only.label] ?? `${tr.label.toLowerCase()} ${only.label}`}, so this trait cannot separate survivors (n=${big(only.n)}).`}</p>
            ) : pair.length ? pair.map((b, i) => (
              <div className="od-band" key={b.label}>
                <span>{b.label}</span>
                <span className="od-track">
                  <span className="od-bar" data-best={i === 0 && pair.length > 1 && c.gap !== null ? true : undefined} style={{ width: `${(pctOf(tr, b) / max) * 100}%` }} />
                  <span className="od-avg" style={{ left: `${(avg / max) * 100}%` }} />
                </span>
                <b>{pc(pctOf(tr, b))}</b>
                <Tooltip text={`${big(kOf(tr, b))} of ${big(b.n)} ${OUT[shownOf(tr, outcome)]}${t.weighted ? ", share weighted by launches" : ""}`}><span className="mono">{`n=${big(b.n)}`}</span></Tooltip>
              </div>
            )) : <p className="od-one">{tr.since ? `Collecting since ${tr.since}: no band has ${TRAIT_RULE.minBand} tokens yet.` : `No band has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
          </div>
        );
      })}
    </div>
  );
}

/** "What goes with survival": best vs worst band per trait in a 2×2 grid; the switch applies to GT Score and developer share. */
export function TraitsCard({ traits, launches, def }: { traits: Traits; launches?: Traits; def: string }) {
  const [outcome, setOutcome] = useState<TraitOutcome>("ever");
  const ok24 = can24(traits);
  const avg = (t: Traits) => pc((outcome === "ever" ? t.overall.pct : t.overall.pct24) ?? 0);
  const button = (o: TraitOutcome, label: string, disabled = false) => {
    const b = <button className="mono" data-on={outcome === o} disabled={disabled} onClick={() => setOutcome(o)}>{label}</button>;
    return disabled ? <Tooltip text={`not enough data yet: neither GT Score nor developer share has ${TRAIT_RULE.minBestAlive} tokens alive at 24 h in its better band`}>{b}</Tooltip> : b;
  };
  return (
    <div className="dz-block" data-alive24={ok24 ? "on" : "off"} style={{ borderTop: "1px solid var(--line)" }}>
      <div className="dz-block-head">
        <h3>What goes with survival</h3>
        <Info text={`Launch traits against survival. Each trait shows its best and worst band; a band needs ${TRAIT_RULE.minBand} tokens, a “× gap” also ${TRAIT_RULE.minBestAlive} alive in both bands compared (with fewer in the lower band the card gives the counts, not a ratio). The switch sets the outcome for GT Score and developer share; Early trading and Socials keep their own outcome, written under their name. The dashed line is the average for that outcome.`} />
        <span className="mono">{`best vs worst band · n=${big(traits.eligible)} pump.fun · ${defLabel(def)}`}</span>
        <span className="dz-head-right">
          <span className="mono od-avg-key">{`avg ${avg(traits)}`}</span>
          <span className="dz-seg">{button("ever", "EVER ALIVE")}{button("alive24", "ALIVE 24 H", !ok24)}</span>
        </span>
      </div>
      <p className="dz-lead">{insightText(traits, outcome, "pump.fun")}<Info text="A correlation, not a cause: traits that go with survival do not make a token survive." /></p>
      <TraitGrid t={traits} outcome={outcome} who="pump.fun" />
      {launches && (
        <details className="od-details">
          <summary className="mono">{`All launchpads except PumpSwap · weighted by launches · n=${big(launches.eligible)} · average ${avg(launches)}`}</summary>
          <p className="dz-lead" style={{ margin: "10px 0" }}>{insightText(launches, outcome, "New")}</p>
          <TraitGrid t={launches} outcome={outcome} who="new" />
        </details>
      )}
    </div>
  );
}

/* ---------- Chasing the pump (7 December 2026) ---------- */
export type ChasingBand = { label: string; k: number; n: number; pct: number | null; low: number; high: number; kAfter: number; pctAfter: number | null };
export type Chasing = { launchpads: string[]; weighted: boolean; measured: number; bands: ChasingBand[] };

function ChasingGrid({ c, who }: { c: Chasing; who: string }) {
  const band = (label: string) => c.bands.find((b) => b.label === label)!;
  const up = band("2–5×"), down = band("Under 1×"), mid = band("1–2×"), over = band("Over 5×");
  /* the fixed pair (Matej): 2–5× against under 1×, the trait rule (30 tokens a band, 5 doubles in both for a ratio) */
  const cmp = traitCompare([up, down], "ever");
  const label = cmp.gap !== null ? `${gapText(cmp.gap)} gap` : noGapText(cmp, big, "doubles") ?? "no clear difference yet";
  const pair = [up, down].filter((b) => b.n >= TRAIT_RULE.minBand).sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  const max = Math.max(...pair.map((b) => b.pct ?? 0), 0.1) * 1.08;
  const lead = cmp.gap !== null
    ? `${who} tokens already up 2–5× from their first trade when we enter doubled again on the curve ${gapText(cmp.gap)} as often as those below their first price: ${big(up.k)} of ${big(up.n)} (${pc(up.pct ?? 0)}) against ${big(down.k)} of ${big(down.n)} (${pc(down.pct ?? 0)}).`
    : `No clear difference yet between ${who} tokens up 2–5× at entry and those below their first price: a band needs ${TRAIT_RULE.minBand} tokens and ${TRAIT_RULE.minBestAlive} doubles in both for a ratio (${big(up.k)} of ${big(up.n)} against ${big(down.k)} of ${big(down.n)}).`;
  const chaseMore = [
    ...[up, down].filter((b) => b.n > 0 && b.n < TRAIT_RULE.minBand).map((b) => `${b.label} (n=${big(b.n)}): under ${TRAIT_RULE.minBand} tokens, not shown.`),
    mid.n > 0 ? `Middle band: 1–2× ${pc(mid.pct ?? 0)} (n=${big(mid.n)}).` : "",
  ].filter(Boolean).join(" ");
  return (
    <>
      <p className="dz-lead">{lead}<Info text="A correlation, not advice: a price that already rose is not a reason to buy." /></p>
      <div className="od-traits"><div className="od-trait" data-chasing>
        <div className="od-trait-head">
          <b>Price at entry against the first trade</b>
          {chaseMore && <Info text={chaseMore} />}
          <span className="mono od-gap" data-on={cmp.gap !== null || undefined}>{label}</span>
        </div>
        <span className="mono od-out" data-fixed>doubled from entry · on the curve · own outcome</span>
        {pair.length ? pair.map((b, i) => (
          <div className="od-band" key={b.label}>
            <span>{b.label}</span>
            <span className="od-track"><span className="od-bar" data-best={i === 0 && pair.length > 1 && cmp.gap !== null ? true : undefined} style={{ width: `${((b.pct ?? 0) / max) * 100}%` }} /></span>
            <b>{pc(b.pct ?? 0)}</b>
            <Tooltip text={`${big(b.k)} of ${big(b.n)} doubled from the entry price before graduation${c.weighted ? ", share weighted by launches" : ""}`}><span className="mono">{`n=${big(b.n)}`}</span></Tooltip>
          </div>
        )) : <p className="od-one">{`No band has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
        {over.n > 0 && <span className="od-few" data-over>{`Over 5× at entry (n=${big(over.n)}): ${big(over.k)} doubled on the curve, ${big(over.kAfter)} at graduation or after it`}<Info text="These tokens are near the end of the curve when we enter. Their doubles come when the curve completes and the token moves to its new pool, not from trading on the curve." /></span>}
      </div></div>
    </>
  );
}

/** "Chasing the pump": entry price (minutes 5–15) against the first trade, and the 2× on the curve. */
export function ChasingCard({ data, launches }: { data: Chasing; launches?: Chasing }) {
  return (
    <div className="dz-block" style={{ borderTop: "1px solid var(--line)" }}>
      <div className="dz-block-head">
        <h3>Chasing the pump</h3>
        <Info text="Bands by how far the price rose from the first trade (minute 0–1) to our entry (volume-weighted price of minutes 5–15). Outcome: the price doubled from the entry while the token was still on its launch curve, by the lottery rule (a peak that held two traded minutes). The price often doubles in the curve's last minute as bots complete it, so peaks at graduation and after are counted apart. Tokens that graduated before minute 15 are left out." />
        <span className="mono">{`entry vs first trade · n=${big(data.measured)} pump.fun · prices only`}</span>
      </div>
      {/* two columns on a wide screen (9 December 2026): pump.fun beside all launchpads, no empty right half */}
      <div className="od-chase-pair">
        <div><span className="mono od-chase-label">{`pump.fun · n=${big(data.measured)}`}</span><ChasingGrid c={data} who="pump.fun" /></div>
        {launches && <div><span className="mono od-chase-label">{`All launchpads except PumpSwap · weighted by launches · n=${big(launches.measured)}`}</span><ChasingGrid c={launches} who="New" /></div>}
      </div>
    </div>
  );
}
