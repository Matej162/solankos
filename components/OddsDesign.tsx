"use client";
import { useState } from "react";
import { launchpadColor, launchpadName } from "@/lib/launchpads";
import { lotteryText, traitCompare, traitOneBand, gapText, TRAIT_RULE, type TraitBand, type TraitOutcome } from "@/lib/core/odds";
import { Info, Tooltip } from "@/components/Tooltip";

/*
 * Odds page parts after Design's "SP Odds" (6 December 2026): the look is Design's, every number and rule ours.
 */

export type Reach = { multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null; oneInHigh: number | null };
export type LotteryRow = { launchpads: string[]; weighted?: boolean; nEff?: number; pools: number; priced: number; noBaseline: number; measured: number; reached: Reach[] };
export type Band = TraitBand & { low: number; high: number; low24?: number; high24?: number };
export type Traits = { launchpads?: string[]; weighted?: boolean; eligible: number; overall: Band; traits: Array<{ id: string; label: string; bands: Band[]; since?: string }> };

const big = (v: number) => Math.round(v).toLocaleString("en-US");
/* a share in percent: two decimals under 1 %, one under 10 %, whole from 10 % */
const pc = (v: number) => (v === 0 ? `${v.toFixed(0)}%` : v < 0.995 ? `${v.toFixed(2)}%` : v < 9.95 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);

/* the level's colour (Design): 2× green, 10× teal, 100× and 1,000× grey-blue */
const LEVEL: Record<number, string> = { 2: "var(--odds-2)", 10: "var(--odds-10)", 100: "var(--odds-100)", 1000: "var(--odds-100)" };

function Cell({ r, mode }: { r: Reach; mode: "oneIn" | "pct" }) {
  const c = lotteryText(r, true);
  if (c.kind === "empty") return <td className="od-cell" data-kind="empty"><b>–</b><span className="mono">no data</span></td>;
  /* "%" shows the same rule: a share only from 5 tokens; fewer keep "k of n measured", the best case as a share */
  let main = c.main, sub = c.sub;
  if (mode === "pct") {
    if (c.kind === "point") { main = pc(100 / r.oneIn!); sub = `${pc(r.oneInHigh ? 100 / r.oneInHigh : 0)}–${pc(100 / r.oneInLow!)}`; }
    else if (r.oneInLow) sub = `${c.kind === "few" ? "at best about" : "at best"} ${pc(100 / r.oneInLow)}`;
  }
  return (
    <td className="od-cell" data-kind={c.kind} style={c.kind === "none" ? undefined : { background: `color-mix(in oklch, ${LEVEL[r.multiple]} ${c.kind === "point" ? 100 : 45}%, transparent)` }}>
      <b>{main}</b><span className="mono">{sub}</span>
    </td>
  );
}

/** The ladder: one row per launchpad (unweighted), "All launches" weighted first, PumpSwap last and apart. */
export function Ladder({ rows, swap, head, lead }: { rows: LotteryRow[]; swap?: LotteryRow; head: React.ReactNode; lead: string }) {
  const [mode, setMode] = useState<"oneIn" | "pct">("oneIn");
  const levels = rows[0].reached.map((r) => r.multiple);
  return (
    <div className="dz-block" data-ladder-mode={mode}>
      <div className="dz-block-head">
        {head}
        <span className="dz-head-right">
          <span className="dz-seg">
            <button className="mono" data-on={mode === "oneIn"} onClick={() => setMode("oneIn")}>1 IN N</button>
            <button className="mono" data-on={mode === "pct"} onClick={() => setMode("pct")}>%</button>
          </span>
        </span>
      </div>
      <p className="dz-lead">{lead}</p>
      <div style={{ overflowX: "auto" }}>
        <table className="od-ladder">
          <thead><tr><th>Launchpad</th>{levels.map((m) => <th key={m}>{`${m.toLocaleString("en-US")}×`}</th>)}</tr></thead>
          <tbody>
            {[...rows, ...(swap ? [swap] : [])].map((l) => {
              const all = l.launchpads.length > 1, isSwap = l === swap;
              return (
                <tr key={l.launchpads.join()} data-swap={isSwap || undefined}>
                  <td className="od-name">
                    <span className="od-dot" style={{ background: all ? "linear-gradient(135deg, #9945ff, #14f195)" : launchpadColor(l.launchpads[0]) }} />
                    <span>
                      <b>{all ? "All launches (weighted)" : launchpadName(l.launchpads[0])}</b>
                      <span className="mono">{`n=${big(l.measured)} measured of ${big(l.priced)}${isSwap ? " · after graduation, not in All" : ""}`}</span>
                    </span>
                  </td>
                  {l.reached.map((r) => <Cell key={r.multiple} r={r} mode={mode} />)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const PHRASE: Record<string, Record<string, string>> = {
  socials: { "Has X or website": "an X account or a website", "No socials": "no website, X, Telegram or Discord" },
  dev: { "0%": "a developer wallet holding 0%", "0–5%": "a developer wallet holding up to 5%", "Over 5%": "a developer wallet holding over 5%" },
  gt: { "Under 40": "a GT Score under 40", "40–70": "a GT Score of 40–70", "70 or higher": "a GT Score of 70 or higher" },
};
const OUT: Record<TraitOutcome, string> = { ever: "ever alive", alive24: "alive at 24 h" };

/** The strongest valid "× gap" of one set of traits, or null (the rule in lib/core/odds.ts). */
export function strongest(t: Traits, outcome: TraitOutcome) {
  let top: { id: string; label: string; c: ReturnType<typeof traitCompare> } | null = null;
  for (const tr of t.traits) {
    if (traitOneBand(tr.bands)) continue;
    const c = traitCompare(tr.bands, outcome);
    if (c.gap !== null && (!top || c.gap > top.c.gap!)) top = { id: tr.id, label: tr.label, c };
  }
  return top;
}
/* 24 h needs one trait whose best shown band has MIN_BEST_ALIVE tokens alive at 24 h */
const can24 = (t: Traits) => t.traits.some((tr) => !traitOneBand(tr.bands) && traitCompare(tr.bands, "alive24").shown.length >= 2 && traitCompare(tr.bands, "alive24").bestAlive >= TRAIT_RULE.minBestAlive);

export function insightText(t: Traits, outcome: TraitOutcome, who: string) {
  const s = strongest(t, outcome);
  if (!s) return `No trait shows a clear difference yet: a band needs ${TRAIT_RULE.minBand} tokens and the better one ${TRAIT_RULE.minBestAlive} ${OUT[outcome]}.`;
  const { best, worst, gap } = s.c;
  const k = (b: Band | TraitBand) => (outcome === "ever" ? b.k : b.k24 ?? 0), p = (b: Band | TraitBand) => (outcome === "ever" ? b.pct : b.pct24) ?? 0;
  return `${who} tokens with ${PHRASE[s.id]?.[best!.label] ?? best!.label} were ${OUT[outcome]} ${gapText(gap!)} as often as those with ${PHRASE[s.id]?.[worst!.label] ?? worst!.label}: ${k(best!)} of ${big(best!.n)} (${pc(p(best!))}) against ${k(worst!)} of ${big(worst!.n)} (${pc(p(worst!))}).`;
}

function TraitGrid({ t, outcome, who }: { t: Traits; outcome: TraitOutcome; who: string }) {
  const avg = (outcome === "ever" ? t.overall.pct : t.overall.pct24) ?? 0;
  const pctOf = (b: TraitBand) => (outcome === "ever" ? b.pct : b.pct24) ?? 0;
  const kOf = (b: TraitBand) => (outcome === "ever" ? b.k : b.k24 ?? 0);
  /* one scale for every bar in the card, so bars compare across traits */
  const max = Math.max(avg, ...t.traits.flatMap((tr) => traitCompare(tr.bands, outcome).shown.map(pctOf)), 0.1) * 1.08;
  return (
    <div className="od-traits">
      {t.traits.map((tr) => {
        const only = traitOneBand(tr.bands);
        const c = traitCompare(tr.bands, outcome);
        const pair = c.worst ? [c.best!, c.worst] : c.best ? [c.best] : [];
        const noneInWorst = c.gap === null && c.worst && pctOf(c.worst) === 0 && c.bestAlive >= TRAIT_RULE.minBestAlive;
        const hidden = tr.bands.filter((b) => b.n > 0 && b.n < TRAIT_RULE.minBand);
        return (
          <div className="od-trait" key={tr.id}>
            <div className="od-trait-head">
              <b>{tr.label}</b>
              {tr.id === "socials" && <Info text={`Links listed in CoinGecko Token Info when the token was captured: a website or an X account, against none of website, X, Telegram and Discord (tokens with only Telegram or Discord are in neither band). Stored from the capture of ${tr.since ?? "7 Dec"} on; earlier tokens are not filled in, because Token Info read now is not the state at launch.`} />}
              {!only && <span className="mono od-gap" data-on={c.gap !== null || undefined}>{c.gap !== null ? `${gapText(c.gap)} gap` : noneInWorst ? "none alive in the lower band" : `no clear difference yet${tr.since && c.gap === null ? ` · collecting since ${tr.since}` : ""}`}</span>}
            </div>
            {only ? (
              <p className="od-one">{`At launch almost every ${who} token has ${PHRASE[tr.id]?.[only.label] ?? `${tr.label.toLowerCase()} ${only.label}`}, so this trait cannot separate survivors (n=${big(only.n)}).`}</p>
            ) : pair.length ? pair.map((b, i) => (
              <div className="od-band" key={b.label}>
                <span>{b.label}</span>
                <span className="od-track">
                  <span className="od-bar" data-best={i === 0 && pair.length > 1 && c.gap !== null ? true : undefined} style={{ width: `${(pctOf(b) / max) * 100}%` }} />
                  <span className="od-avg" style={{ left: `${(avg / max) * 100}%` }} />
                </span>
                <b>{pc(pctOf(b))}</b>
                <Tooltip text={`${kOf(b)} of ${big(b.n)} ${OUT[outcome]}${t.weighted ? ", share weighted by launches" : ""}`}><span className="mono">{`n=${big(b.n)}`}</span></Tooltip>
              </div>
            )) : <p className="od-one">{`No band has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
            {!only && hidden.length > 0 && <span className="od-few">{`${hidden.map((b) => `${b.label} (n=${b.n})`).join(", ")}: under ${TRAIT_RULE.minBand} tokens, not shown`}</span>}
            {!only && c.shown.length > 2 && <span className="od-few">{`${c.shown.filter((b) => b !== c.best && b !== c.worst).map((b) => `${b.label} ${pc(pctOf(b))} (n=${big(b.n)})`).join(", ")}: middle band`}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** "What goes with survival": best vs worst band per trait, Ever alive / Alive 24 h. */
export function TraitsCard({ traits, launches, def }: { traits: Traits; launches?: Traits; def: string }) {
  const [outcome, setOutcome] = useState<TraitOutcome>("ever");
  const ok24 = can24(traits);
  const avg = (t: Traits) => pc((outcome === "ever" ? t.overall.pct : t.overall.pct24) ?? 0);
  const button = (o: TraitOutcome, label: string, disabled = false) => {
    const b = <button className="mono" data-on={outcome === o} disabled={disabled} onClick={() => setOutcome(o)}>{label}</button>;
    return disabled ? <Tooltip text={`not enough data yet: no trait has ${TRAIT_RULE.minBestAlive} tokens alive at 24 h in its better band`}>{b}</Tooltip> : b;
  };
  return (
    <div className="dz-block" data-alive24={ok24 ? "on" : "off"} style={{ borderTop: "1px solid var(--line)" }}>
      <div className="dz-block-head">
        <h3>What goes with survival</h3>
        <Info text={`Launch traits read from CoinGecko Token Info near launch, against the share ${OUT[outcome]}. Each trait shows its best and worst band; a band needs ${TRAIT_RULE.minBand} tokens, a “× gap” also ${TRAIT_RULE.minBestAlive} alive in the better band. The dashed line is the average.`} />
        <span className="mono">{`best vs worst band · n=${big(traits.eligible)} pump.fun · ${def}`}</span>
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
