"use client";
import { useState } from "react";
import { LaunchpadLabel } from "@/components/LaunchpadMark";
import { Info, Tooltip } from "@/components/Tooltip";
import { LaunchHour } from "@/components/OddsParts";
import { GT_SCORE_SHORT, gapText, traitCompare, TRAIT_RULE, type TraitBand } from "@/lib/core/odds";
import { pcOf } from "@/lib/core/insight";
import { fmtLiquidity } from "@/lib/core/liquidity";
import { defLabel } from "@/lib/core/survival-rules";
import type { Chasing, ChasingBand, LotteryRow, PoolLiquidity, Traits } from "@/components/OddsDesign";

/*
 * The lower part of Odds (12 December 2026, Matej; structure proposed in the report of 12 December): two tabs, each a
 * question or a finding in one sentence + bars on a labelled axis + an "i" with its base; under them, always open since
 * 13 December 2026, the cards Launch hour, After graduation and Developer wallet share. Every number comes from the
 * existing cache (chasing, traits, lottery, launch hour); every sentence is built from it on each render, nothing is
 * typed in by hand (the conditions are in findingSentence and devSentence).
 */

const big = (v: number) => Math.round(v).toLocaleString("en-US");
/* a share in percent, the same format as the insights (lib/core/insight.ts) */
const pc = pcOf;
const kOfN = (k: number, n: number) => `${big(k)} of ${big(n)}`;
/* "× gap" in a sentence only with a clear margin over the rule's minimum (Matej, 12 December 2026): the lower band
 * needs at least twice TRAIT_RULE.minBestAlive hits, so a band just over the threshold gives counts, not a ratio */
const MIN_LOWER_FOR_RATIO = 2 * TRAIT_RULE.minBestAlive;
const ratioOk = (gap: number | null, lowerK: number) => gap !== null && lowerK >= MIN_LOWER_FOR_RATIO;
const about = (gap: number) => `about ${gap >= 1.95 ? Math.round(gap) : gapText(gap).replace("×", "")}×`;
/* a sentence starts with a capital, except the brand pump.fun */
const cap = (s: string) => (s.startsWith("pump.fun") ? s : s.charAt(0).toUpperCase() + s.slice(1));

/* "Which launchpad?" went on 13 December 2026 (Matej): the ladder by launchpad above the tabs answers it */
type Tab = "late" | "traits";
const TABS: Array<[Tab, string, string]> = [["late", "Does buying late pay?", "Buying late"], ["traits", "What goes with survival?", "Survival traits"]];

/* ---------- bars on a labelled axis (13 December 2026, Matej: a full bar is not 100 %) ---------- */
/** The axis end and its ticks: a round step so that 2–4 steps cover the largest share. */
function axisOf(maxPct: number) {
  const m = Math.max(maxPct, 0.1);
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50].find((s) => Math.ceil(m / s) <= 4) ?? 50;
  const end = Math.min(100, step * Math.ceil(m / step));
  const ticks = Array.from({ length: Math.round(end / step) + 1 }, (_, i) => +(i * step).toFixed(2));
  return { end, ticks };
}
type BarRow = { key: string; label: React.ReactNode; pct: number; k: number; n: number; best?: boolean; tip?: React.ReactNode };
/** Bars on one scale: the label and "share · k of n" above each bar, the axis with its ticks under them. */
function Bars({ rows }: { rows: BarRow[] }) {
  const { end, ticks } = axisOf(Math.max(...rows.map((r) => r.pct), 0));
  return (
    <div className="od-hbars">
      {rows.map((r) => {
        const count = <span className="mono">{kOfN(r.k, r.n)}</span>;
        return (
          <div key={r.key} className="od-hbar">
            <div className="od-hbar-top"><span>{r.label}</span><span className="od-hbar-val"><b>{pc(r.pct)}</b>{r.tip ? <Tooltip text={r.tip}><span tabIndex={0}>{count}</span></Tooltip> : count}</span></div>
            <span className="od-track"><span className="od-bar" data-best={r.best || undefined} style={{ width: `${Math.max(0.5, (r.pct / end) * 100)}%` }} /></span>
          </div>
        );
      })}
      <div className="od-axis" aria-hidden>
        {ticks.map((t, i) => <span key={t} style={{ left: `${(t / end) * 100}%` }} data-edge={i === 0 ? "start" : i === ticks.length - 1 ? "end" : undefined}>{`${t}%`}</span>)}
      </div>
    </div>
  );
}

/**
 * One finding in one sentence, from the bands compared by the trait rule (traitCompare): the better band first, so a
 * reversed direction reads right. Conditions, in order:
 *  - fewer than two bands with TRAIT_RULE.minBand tokens: "too few tokens";
 *  - the better band under TRAIT_RULE.minBestAlive hits: "no clear difference yet";
 *  - else both shares, better first; "(about N× as often)" only when the gap passes the rule (both bands >= 5 hits) and
 *    the lower band has MIN_LOWER_FOR_RATIO hits.
 */
function findingSentence(bands: TraitBand[], subject: (b: TraitBand) => string, other: (b: TraitBand) => string, verb: string, what: string) {
  const c = traitCompare(bands, "ever");
  if (c.shown.length < 2 || !c.best || !c.worst) return `Too few tokens yet to compare ${what}: a group needs ${TRAIT_RULE.minBand} tokens.`;
  if (c.bestAlive < TRAIT_RULE.minBestAlive) return `No clear difference yet by ${what}: the better group needs ${TRAIT_RULE.minBestAlive} tokens that ${verb}.`;
  return `${cap(subject(c.best))} ${verb} ${pc(c.best.pct ?? 0)} of the time; ${other(c.worst)}, ${pc(c.worst.pct ?? 0)}${ratioOk(c.gap, c.worstAlive ?? 0) ? ` (${about(c.gap!)} as often)` : ""}.`;
}

/* ---------- 1) Does buying late pay? (Chasing the pump) ---------- */
const LATE_LABEL: Record<string, string> = { "2–5×": "Already up 2–5× when you buy", "Under 1×": "Already below its first trade when you buy" };
function Late({ data, launches }: { data: Chasing; launches?: Chasing }) {
  const [who, setWho] = useState<"pump" | "all">("pump");
  const c = who === "all" && launches ? launches : data;
  const name = who === "all" && launches ? "" : "pump.fun ";
  const band = (label: string) => c.bands.find((b) => b.label === label)!;
  const up = band("2–5×"), down = band("Under 1×");
  const cmp = traitCompare([up, down], "ever");
  const shown = [up, down].filter((b) => b.n >= TRAIT_RULE.minBand);
  const word = (b: ChasingBand, first: boolean) => (b === up ? `${first ? name : ""}tokens already pumping` : `${first ? name : ""}tokens already falling`);
  const lead = findingSentence([up, down], (b) => word(b as ChasingBand, true), (b) => word(b as ChasingBand, false), "doubled again", "how far the price had moved");
  return (
    <>
      <div className="dz-block-head">
        <p className="od-question" style={{ flex: "1 1 320px" }}>You buy at minutes 5–15. Does the price you pay double later?</p>
        {launches && <span className="dz-head-right"><span className="dz-seg"><button data-on={who === "pump"} onClick={() => setWho("pump")}>pump.fun</button><button data-on={who === "all"} onClick={() => setWho("all")}>All launchpads</button></span></span>}
      </div>
      <p className="dz-lead">{lead}<Info text={`First price: the opening price of the first traded minute (within 2 minutes of launch). Your price: the volume-weighted price of minutes 5–15. Doubled: the price later reached twice your price while the token was still on its launch curve (before graduation; a peak that held two traded minutes). k of n: tokens that doubled of the tokens in the group${c.weighted ? "; shares weighted by launches" : ""}. ${c.weighted ? "All launchpads except PumpSwap" : "pump.fun"}, n=${big(c.measured)}. Momentum, not advice.`} /></p>
      {shown.length ? <Bars rows={shown.map((b) => ({ key: b.label, label: LATE_LABEL[b.label] ?? b.label, pct: b.pct ?? 0, k: b.k, n: b.n, best: cmp.best === b && cmp.gap !== null }))} />
        : <p className="od-one">{`No group has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
    </>
  );
}

/* ---------- 2) What goes with survival? GT Score, Socials, Early trading: one block each ---------- */
const GT_PHRASE: Record<string, string> = { "Under 40": "under 40", "40–70": "of 40–70", "70 or higher": "of 70 or higher" };
const SOCIAL_PHRASE: Record<string, [string, string]> = { "Has X or website": ["with an X account or a website", "Has X or website"], "No socials": ["with no website, X, Telegram or Discord", "No socials"] };
/* Early trading: of the first 15 one-minute candles after launch, how many had any trade (lib/core/survival-rules.ts
 * tradedMinutes); outcome: a real trade 25 h or more after launch */
const EARLY_LABEL: Record<string, string> = { "0–2 min": "Traded in only 0–2 of its first 15 minutes", "3–9 min": "Traded in 3–9 of its first 15 minutes", "10–15 min": "Traded in 10–15 of its first 15 minutes" };
const EARLY_PHRASE: Record<string, string> = { "0–2 min": "that traded in only 0–2 of their first 15 minutes", "3–9 min": "that traded in 3–9 of their first 15 minutes", "10–15 min": "that traded in 10–15 of their first 15 minutes" };

function TraitBlock({ title, info, lead, rows, empty }: { title: string; info: string; lead: string; rows: BarRow[]; empty: string }) {
  return (
    <div className="od-trait-block">
      <div className="dz-block-head"><h3>{title}</h3><Info text={info} /></div>
      <p className="dz-lead">{lead}</p>
      {rows.length ? <Bars rows={rows} /> : <p className="od-one">{empty}</p>}
    </div>
  );
}

function TraitsTab({ traits, def }: { traits: Traits; def: string }) {
  const base = `pump.fun tokens whose Token Info was read within 24 h of launch, each followed for at least 24 h (n=${big(traits.eligible)}, ${defLabel(def)} definition)`;
  const minBand = `A group needs ${TRAIT_RULE.minBand} tokens.`;
  const rowsOf = (bands: TraitBand[], label: (b: TraitBand) => string) => {
    const c = traitCompare(bands, "ever");
    return bands.filter((b) => b.n >= TRAIT_RULE.minBand).map((b) => ({ key: b.label, label: label(b), pct: b.pct ?? 0, k: b.k, n: b.n, best: c.best === b && c.gap !== null }));
  };
  const hiddenOf = (bands: TraitBand[]) => bands.filter((b) => b.n > 0 && b.n < TRAIT_RULE.minBand).map((b) => `${b.label} (n=${big(b.n)})`);

  const gt = traits.traits.find((t) => t.id === "gt");
  const socials = traits.traits.find((t) => t.id === "socials");
  /* Early trading: the two ends of its fixed bands (0–2 and 10–15 traded minutes); the middle band in the "i" */
  const early = traits.traits.find((t) => t.id === "early");
  const earlyEnds = early ? early.bands.filter((b) => b.label !== "3–9 min") : [];
  const earlyMid = early?.bands.find((b) => b.label === "3–9 min");
  return (
    <div className="od-trait-blocks">
      {gt && (() => {
        const hidden = hiddenOf(gt.bands);
        return <TraitBlock title="GT Score" lead={findingSentence(gt.bands, (b) => `pump.fun tokens with a GT Score ${GT_PHRASE[b.label] ?? b.label}`, (b) => `those ${GT_PHRASE[b.label] ?? b.label}`, "ever had a real market", "GT Score")}
          info={`${GT_SCORE_SHORT} Here: ${base}. k of n: tokens that ever had a real market of the tokens in the group. ${minBand}${hidden.length ? ` Not shown: ${hidden.join(", ")}.` : ""} Association, not cause.`}
          rows={rowsOf(gt.bands, (b) => `GT Score ${b.label.toLowerCase()}`)} empty={`No GT Score group has ${TRAIT_RULE.minBand} tokens yet.`} />;
      })()}
      {socials && <TraitBlock title="Socials at launch" lead={findingSentence(socials.bands, (b) => `pump.fun tokens ${SOCIAL_PHRASE[b.label]?.[0] ?? b.label}`, (b) => `those ${SOCIAL_PHRASE[b.label]?.[0] ?? b.label}`, "ever had a real market", "socials")}
        info={`Links in Token Info when the token was captured (stored from ${socials.since ?? "7 Dec"} on). No socials: no website, X, Telegram or Discord. k of n: tokens that ever had a real market of the tokens in the group. ${base}. ${minBand} Association, not cause.`}
        rows={rowsOf(socials.bands, (b) => SOCIAL_PHRASE[b.label]?.[1] ?? b.label)} empty={`No socials group has ${TRAIT_RULE.minBand} tokens yet.`} />}
      {early && <TraitBlock title="Early trading" lead={findingSentence(earlyEnds, (b) => `pump.fun tokens ${EARLY_PHRASE[b.label] ?? b.label}`, (b) => `those ${(EARLY_PHRASE[b.label] ?? b.label).replace(/ of their first 15 minutes$/, "")}`, "were still trading a day later", "early trading")}
        info={`Of the first 15 one-minute candles after launch, how many had at least one trade. Outcome: a real trade 25 h or more after launch, so the first 15 minutes are not part of it. k of n: tokens still trading a day later of the tokens in the group.${earlyMid && earlyMid.n ? ` In between, 3–9 minutes: ${kOfN(earlyMid.k, earlyMid.n)} (${pc(earlyMid.pct ?? 0)}).` : ""} pump.fun tokens read at least 25 h after launch (n=${big(early.eligible ?? 0)}, ${defLabel(def)} definition). ${minBand} Association, not cause.`}
        rows={rowsOf(earlyEnds, (b) => EARLY_LABEL[b.label] ?? b.label)} empty={`No early-trading group has ${TRAIT_RULE.minBand} tokens yet.`} />}
    </div>
  );
}

/* ---------- the cards under the tabs (always open since 13 December 2026): launch hour, after graduation, developer share ---------- */
type HourData = Parameters<typeof LaunchHour>[0]["data"];
const MIN_AFTER = 10;
const EMPTY_POOLS = ["meteora-dbc", "bags-fm"];
const DEV_PHRASE: Record<string, string> = { "0%": "held nothing", "0–5%": "held up to 5%", "Over 5%": "held over 5%" };

/**
 * Developer wallet share in one sentence, by the order of its bands (0 %, 0–5 %, over 5 %). Conditions, in order:
 *  - fewer than two bands with TRAIT_RULE.minBand tokens: "too few tokens";
 *  - no band with TRAIT_RULE.minBestAlive tokens ever alive: "too few alive";
 *  - shares rising (or falling) with the band order and every band with TRAIT_RULE.minBestAlive tokens ever alive (as
 *    the × rule): "the more the developer held, the more (less) often"; with fewer in a band: "no clear pattern yet";
 *  - else (the middle band highest or lowest, or two equal): "no clear pattern", naming the bands that did better
 *    or worse than the middle one.
 */
export function devSentence(bands: TraitBand[]) {
  const shown = bands.filter((b) => b.n >= TRAIT_RULE.minBand);
  if (shown.length < 2) return `Too few tokens yet to compare developer shares: a group needs ${TRAIT_RULE.minBand} tokens.`;
  if (Math.max(...shown.map((b) => b.k)) < TRAIT_RULE.minBestAlive) return `No clear pattern yet: no group has ${TRAIT_RULE.minBestAlive} tokens that ever had a real market.`;
  const p = shown.map((b) => b.pct ?? 0);
  const list = shown.map((b) => `${pc(b.pct ?? 0)} when the developer ${DEV_PHRASE[b.label] ?? b.label}`).join(", ");
  const rising = p.every((v, i) => i === 0 || v > p[i - 1]), falling = p.every((v, i) => i === 0 || v < p[i - 1]);
  if ((rising || falling) && Math.min(...shown.map((b) => b.k)) < TRAIT_RULE.minBestAlive) return `No clear pattern yet: ${list}.`;
  if (rising || falling) return `The more the developer held at launch, the ${rising ? "more" : "less"} often pump.fun tokens ever had a real market: ${list}.`;
  if (shown.length < 3) return `No clear pattern: ${list}.`;
  const mid = shown[1], ends = [shown[0], shown[2]];
  const midP = mid.pct ?? 0;
  if (ends.every((b) => (b.pct ?? 0) > midP) || ends.every((b) => (b.pct ?? 0) < midP)) {
    const better = (ends[0].pct ?? 0) > midP;
    return `No clear pattern: tokens whose developer ${DEV_PHRASE[ends[0].label] ?? ends[0].label} and those whose developer ${DEV_PHRASE[ends[1].label] ?? ends[1].label} both did ${better ? "better" : "worse"} than ${mid.label}.`;
  }
  return `No clear pattern: ${list}.`;
}

function Cards({ hours, def, rows, liquidity, traits, doubles }: { hours: HourData; def: string; rows: LotteryRow[]; liquidity: PoolLiquidity; traits: Traits; doubles: string | null }) {
  const dev = traits.traits.find((t) => t.id === "dev");
  const devShown = dev ? dev.bands.filter((b) => b.n >= TRAIT_RULE.minBand) : [];
  const after = rows.filter((l) => l.after && l.after.measured > 0);
  const levels = rows[0]?.reached.map((r) => r.multiple) ?? [];
  return (
    <>
      <section className="dz-panel dz-block">
        <LaunchHour data={hours} def={def} head={<><h3>Launch hour</h3><Info text="Share of pump.fun tokens ever alive by the UTC hour they launched, with a test of whether the hour matters at all." /><span className="mono">{`pump.fun · UTC · ever alive · ${defLabel(def)}`}</span></>} />
      </section>
      {after.length > 0 && (
        <section className="dz-panel dz-block">
          <div className="dz-block-head"><h3>After graduation</h3><Info text="Graduates only: the peak after graduation against the first price on the new pool. A row needs 10 graduates. k of n: graduates that reached that multiple." /></div>
          {doubles && <p className="dz-lead">{doubles}</p>}
          <div className="tbl-scroll"><table className="table" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Launchpad</th><th style={{ textAlign: "right" }}>Graduates</th>{levels.map((m) => <th key={m}>{`${m.toLocaleString("en-US")}×`}</th>)}</tr></thead>
            <tbody>{after.map((l) => {
              const a = l.after!, liq = EMPTY_POOLS.includes(l.launchpads[0]) ? liquidity[l.launchpads[0]] : undefined;
              return (
                <tr key={l.launchpads.join()} style={{ cursor: "default" }}>
                  <td><span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><LaunchpadLabel id={l.launchpads[0]} size={13} />{liq && liq.median !== null ? <Info text={`New pools are nearly empty (median liquidity ${fmtLiquidity(liq.median)}, n=${big(liq.known)} graduates with a known liquidity), so these peaks can rarely be sold.`} /> : null}</span></td>
                  <td style={{ textAlign: "right" }}>{big(a.measured)}</td>
                  {a.measured >= MIN_AFTER ? a.reached.map((r) => <td key={r.multiple}>{kOfN(r.k, r.n)}</td>) : <td colSpan={levels.length} style={{ color: "var(--dim)" }}>{`too few graduates yet (a row needs ${MIN_AFTER})`}</td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        </section>
      )}
      {dev && (
        <section className="dz-panel dz-block">
          <div className="dz-block-head"><h3>Developer wallet share</h3><Info text={`Share of the supply in the developer's wallet at launch (CoinGecko Token Info), pump.fun, ever alive; a group needs ${TRAIT_RULE.minBand} tokens. With all launchpads together the order of the groups is not the same, so this trait is not used as a finding elsewhere. Association, not cause.`} /><span className="mono">{`n=${big(traits.eligible)} pump.fun · ${defLabel(def)}`}</span></div>
          <p className="dz-lead">{devSentence(dev.bands)}</p>
          {devShown.length ? <Bars rows={devShown.map((b) => ({ key: b.label, label: `${b.label} held`, pct: b.pct ?? 0, k: b.k, n: b.n }))} /> : <p className="od-one">{`No group has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
        </section>
      )}
    </>
  );
}

export function OddsTabs({ chasing, chasingLaunches, traits, rows, hours, def, liquidity = {}, doubles }: { chasing?: Chasing; chasingLaunches?: Chasing; traits: Traits; rows: LotteryRow[]; hours: HourData; def: string; liquidity?: PoolLiquidity; doubles: string | null }) {
  const [tab, setTab] = useState<Tab>(chasing ? "late" : "traits");
  const tabs = TABS.filter(([id]) => id !== "late" || chasing);
  return (
    <>
      <section className="dz-panel dz-block">
        {/* one line on every screen (Matej): the strip scrolls sideways on a phone and uses the short names there */}
        <div className="od-tabs" role="tablist" aria-label="Odds findings">
          {tabs.map(([id, long, short]) => (
            <button key={id} role="tab" aria-selected={tab === id} data-on={tab === id} onClick={() => setTab(id)}><span className="od-tab-long">{long}</span><span className="od-tab-short">{short}</span></button>
          ))}
        </div>
        <div role="tabpanel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {tab === "late" && chasing && <Late data={chasing} launches={chasingLaunches} />}
          {tab === "traits" && <TraitsTab traits={traits} def={def} />}
        </div>
      </section>
      <Cards hours={hours} def={def} rows={rows} liquidity={liquidity} traits={traits} doubles={doubles} />
    </>
  );
}
