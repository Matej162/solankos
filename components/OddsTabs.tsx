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
 * The lower part of Odds (12 December 2026, Matej; structure proposed in the report of 12 December): two tabs and,
 * under them, always open since 13 December 2026, the cards Launch hour, After graduation and Developer wallet share.
 * 13 December 2026 (Matej, a round for clarity): every card's title is a question and its first sentence a short answer
 * that says what "better" measures (ever had a real market, doubled, still trading a day later). Every number comes
 * from the existing cache; every sentence is built from it on each render, nothing is typed in by hand (the conditions
 * are in per100, findingSentence, lateSummary, afterSentence, devSentence and LaunchHour).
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
/* two significant figures: 196 → 200, 1,176 → 1,200 */
const sig2 = (v: number) => { const m = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1); return Math.round(v / m) * m; };

/**
 * A share in plain counts (13 December 2026, Matej): "12 in 100" from 9.5 %, "about 4 in 100" from 1 %, "about 1 in 200"
 * under 1 %; with fewer than TRAIT_RULE.minBestAlive hits the plain count ("3 of 1,234"), with none "none of n".
 */
function per100(b: { k: number; n: number; pct: number | null }) {
  if (!b.n) return "–";
  if (b.k === 0) return `none of ${big(b.n)}`;
  if (b.k < TRAIT_RULE.minBestAlive) return kOfN(b.k, b.n);
  const p = b.pct ?? (b.k / b.n) * 100;
  if (p >= 9.5) return `${Math.round(p)} in 100`;
  if (p >= 1) return `about ${Math.round(p)} in 100`;
  return `about 1 in ${big(sig2(100 / p))}`;
}

/* "Which launchpad?" went on 13 December 2026 (Matej): the ladder by launchpad above the tabs answers it */
type Tab = "late" | "traits";
const TABS: Array<[Tab, string, string]> = [["late", "Does buying late pay?", "Buying late"], ["traits", "What goes with survival?", "Survival traits"]];

/* ---------- bars on a fixed 0–100 % axis (13 December 2026, Matej: one scale for every trait) ---------- */
const TICKS = [0, 25, 50, 75, 100];
type BarRow = { key: string; label: React.ReactNode; pct: number; k: number; n: number; best?: boolean; tip?: React.ReactNode };
/** Bars on the 0–100 % scale: the label and "share · k of n" above each bar, the axis with its ticks under them. */
function Bars({ rows }: { rows: BarRow[] }) {
  return (
    <div className="od-hbars">
      {rows.map((r) => {
        const count = <span className="mono">{kOfN(r.k, r.n)}</span>;
        return (
          <div key={r.key} className="od-hbar">
            <div className="od-hbar-top"><span>{r.label}</span><span className="od-hbar-val"><b>{pc(r.pct)}</b>{r.tip ? <Tooltip text={r.tip}><span tabIndex={0}>{count}</span></Tooltip> : count}</span></div>
            <span className="od-track"><span className="od-bar" data-best={r.best || undefined} style={{ width: `${Math.max(0.5, Math.min(100, r.pct))}%` }} /></span>
          </div>
        );
      })}
      <div className="od-axis" aria-hidden>
        {TICKS.map((t, i) => <span key={t} style={{ left: `${t}%` }} data-edge={i === 0 ? "start" : i === TICKS.length - 1 ? "end" : undefined}>{`${t}%`}</span>)}
      </div>
    </div>
  );
}

/**
 * One finding in one sentence, from the bands compared by the trait rule (traitCompare): the better band first, so a
 * reversed direction reads right; shares as "N in 100" (per100). Conditions, in order:
 *  - fewer than two bands with TRAIT_RULE.minBand tokens: "too few tokens";
 *  - the better band under TRAIT_RULE.minBestAlive hits: "no clear difference yet";
 *  - else both shares, better first; "(about N× as often)" only when the gap passes the rule (both bands >= 5 hits) and
 *    the lower band has MIN_LOWER_FOR_RATIO hits.
 */
function findingSentence(bands: TraitBand[], subject: (b: TraitBand) => string, other: (b: TraitBand) => string, verb: string, what: string) {
  const c = traitCompare(bands, "ever");
  if (c.shown.length < 2 || !c.best || !c.worst) return `Too few tokens yet to compare ${what}: a group needs ${TRAIT_RULE.minBand} tokens.`;
  if (c.bestAlive < TRAIT_RULE.minBestAlive) return `No clear difference yet by ${what}: the better group needs ${TRAIT_RULE.minBestAlive} tokens that ${verb}.`;
  return `${cap(subject(c.best))} ${verb} ${per100(c.best)} times; ${other(c.worst)}, ${per100(c.worst)}${ratioOk(c.gap, c.worstAlive ?? 0) ? ` (${about(c.gap!)} as often)` : ""}.`;
}

/* ---------- 1) Does buying late pay? (Chasing the pump): one 10×10 grid per band, "per 100 tokens" ---------- */
const LATE_LABEL: Record<string, string> = { "2–5×": "Already up 2–5× when you buy", "Under 1×": "Already below its first trade" };
const LATE_SUBJECT: Record<string, string> = { "2–5×": "tokens already pumping", "Under 1×": "tokens already falling" };

/** 100 squares, filled row by row: as many as the share in percent, the last one in part (0.51 % → half a square). */
function Per100({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="od-grid" role="img" aria-label={`${label}: ${pc(pct)}, ${pct < 1 ? "less than one" : Math.round(pct)} of 100 squares filled`}>
      {Array.from({ length: 100 }, (_, i) => {
        const f = Math.max(0, Math.min(1, pct - i));
        return <span key={i} data-full={f >= 1 || undefined} style={f > 0 && f < 1 ? ({ "--f": `${(f * 100).toFixed(0)}%` } as React.CSSProperties) : undefined} data-part={f > 0 && f < 1 || undefined} />;
      })}
    </div>
  );
}

/**
 * The line under the grids. Conditions, in order:
 *  - fewer than two bands with TRAIT_RULE.minBand tokens: "too few tokens";
 *  - the better band under TRAIT_RULE.minBestAlive tokens that doubled: "no clear difference yet";
 *  - the ratio passes (as findingSentence): "{better} doubled about N× as often";
 *  - else: "{better} doubled more often", and why there is no ratio.
 */
function lateSummary(up: ChasingBand, down: ChasingBand) {
  const c = traitCompare([up, down], "ever");
  if (c.shown.length < 2 || !c.best || !c.worst) return `Too few tokens yet to compare the two groups: a group needs ${TRAIT_RULE.minBand} tokens.`;
  if (c.bestAlive < TRAIT_RULE.minBestAlive) return `No clear difference yet: the better group needs ${TRAIT_RULE.minBestAlive} tokens that doubled again.`;
  const who = cap(LATE_SUBJECT[c.best.label] ?? c.best.label);
  return ratioOk(c.gap, c.worstAlive ?? 0) ? `${who} doubled ${about(c.gap!)} as often.` : `${who} doubled more often; the other group has too few that doubled for a reliable ratio.`;
}

function Late({ data, launches }: { data: Chasing; launches?: Chasing }) {
  const [who, setWho] = useState<"pump" | "all">("pump");
  const c = who === "all" && launches ? launches : data;
  const band = (label: string) => c.bands.find((b) => b.label === label)!;
  const up = band("2–5×"), down = band("Under 1×");
  const shown = [up, down].filter((b) => b.n >= TRAIT_RULE.minBand);
  return (
    <>
      <div className="dz-block-head">
        <p className="od-question" style={{ flex: "1 1 320px" }}>You buy at minutes 5–15. Does the price you pay double later?<Info text={`First price: the opening price of the first traded minute (within 2 minutes of launch). Your price: the volume-weighted price of minutes 5–15. Doubled: the price later reached twice your price while the token was still on its launch curve (before graduation; a peak that held two traded minutes). Each grid is 100 tokens of the group: a filled square is one that doubled. k of n: tokens that doubled of the tokens in the group${c.weighted ? "; shares weighted by launches" : ""}. ${c.weighted ? "All launchpads except PumpSwap" : "pump.fun"}, n=${big(c.measured)}. Momentum, not advice.`} /></p>
        {launches && <span className="dz-head-right"><span className="dz-seg"><button data-on={who === "pump"} onClick={() => setWho("pump")}>pump.fun</button><button data-on={who === "all"} onClick={() => setWho("all")}>All launchpads</button></span></span>}
      </div>
      {shown.length ? (
        <div className="od-late">
          {shown.map((b) => (
            <div key={b.label} className="od-late-band">
              <p className="od-late-line"><b>{LATE_LABEL[b.label] ?? b.label}</b>{`: ${per100(b)} doubled again.`}</p>
              <div className="od-late-body">
                <Per100 pct={b.pct ?? 0} label={LATE_LABEL[b.label] ?? b.label} />
                <div className="od-late-num"><b>{pc(b.pct ?? 0)}</b><span className="mono">{kOfN(b.k, b.n)}</span></div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <p className="dz-lead">{lateSummary(up, down)}</p>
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
        return <TraitBlock title="Does the GT Score matter?" lead={findingSentence(gt.bands, (b) => `pump.fun tokens with a GT Score ${GT_PHRASE[b.label] ?? b.label}`, (b) => `those ${GT_PHRASE[b.label] ?? b.label}`, "ever had a real market", "GT Score")}
          info={`${GT_SCORE_SHORT} Here: ${base}. k of n: tokens that ever had a real market of the tokens in the group. ${minBand}${hidden.length ? ` Not shown: ${hidden.join(", ")}.` : ""} Association, not cause.`}
          rows={rowsOf(gt.bands, (b) => `GT Score ${b.label.toLowerCase()}`)} empty={`No GT Score group has ${TRAIT_RULE.minBand} tokens yet.`} />;
      })()}
      {socials && <TraitBlock title="Do socials at launch matter?" lead={findingSentence(socials.bands, (b) => `pump.fun tokens ${SOCIAL_PHRASE[b.label]?.[0] ?? b.label}`, (b) => `those ${SOCIAL_PHRASE[b.label]?.[0] ?? b.label}`, "ever had a real market", "socials")}
        info={`Links in Token Info when the token was captured (stored from ${socials.since ?? "7 Dec"} on). No socials: no website, X, Telegram or Discord. k of n: tokens that ever had a real market of the tokens in the group. ${base}. ${minBand} Association, not cause.`}
        rows={rowsOf(socials.bands, (b) => SOCIAL_PHRASE[b.label]?.[1] ?? b.label)} empty={`No socials group has ${TRAIT_RULE.minBand} tokens yet.`} />}
      {early && <TraitBlock title="Does early trading matter?" lead={findingSentence(earlyEnds, (b) => `pump.fun tokens ${EARLY_PHRASE[b.label] ?? b.label}`, (b) => `those ${(EARLY_PHRASE[b.label] ?? b.label).replace(/ of their first 15 minutes$/, "")}`, "were still trading a day later", "early trading")}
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
 * After graduation in one sentence, for pump.fun (or, with fewer than MIN_AFTER graduates there, the launchpad with
 * the most graduates that has MIN_AFTER): how many doubled from their first price on the new pool, and how many reached
 * 10×. Plain counts, the rows are small. Conditions: no launchpad with MIN_AFTER graduates → "too few graduates yet";
 * none doubled → "No: none of n…"; else "k of n … doubled".
 */
function afterSentence(rows: LotteryRow[]) {
  const ok = rows.filter((l) => l.after && l.after.measured >= MIN_AFTER);
  const row = ok.find((l) => l.launchpads[0] === "pump-fun") ?? [...ok].sort((a, b) => b.after!.measured - a.after!.measured)[0];
  if (!row) return `Too few graduates yet to say: a launchpad needs ${MIN_AFTER}.`;
  const a = row.after!, r2 = a.reached.find((r) => r.multiple === 2), r10 = a.reached.find((r) => r.multiple === 10);
  const name = row.launchpads[0] === "pump-fun" ? "pump.fun" : null;
  const where = name ? `On ${name}` : "On the launchpad with the most graduates";
  if (!r2 || r2.k === 0) return `No: ${where.toLowerCase()}, none of ${big(a.measured)} graduates doubled from their first price on the new pool.`;
  return `Sometimes. ${where}, ${kOfN(r2.k, r2.n)} graduates doubled from their first price on the new pool; ${!r10 || r10.k === 0 ? "none" : big(r10.k)} reached 10×.`;
}

/**
 * Developer wallet share: a short answer, then the shares from the highest to the lowest (13 December 2026, Matej).
 * Conditions, in order:
 *  - fewer than two bands with TRAIT_RULE.minBand tokens: "Not yet: too few tokens";
 *  - no band with TRAIT_RULE.minBestAlive tokens ever alive: "Not yet: too few alive";
 *  - shares rising (or falling) with the band order (0 %, 0–5 %, over 5 %) and every band with TRAIT_RULE.minBestAlive
 *    tokens ever alive (as the × rule): "Yes: the more the developer held, the more (less) often…";
 *    rising or falling with fewer in a band: "Not clearly yet." and the shares;
 *  - else (the middle band highest or lowest, or two equal): "Not clearly." and the shares, highest first.
 */
export function devSentence(bands: TraitBand[]) {
  const shown = bands.filter((b) => b.n >= TRAIT_RULE.minBand);
  if (shown.length < 2) return `Not yet: too few tokens to compare developer shares (a group needs ${TRAIT_RULE.minBand} tokens).`;
  if (Math.max(...shown.map((b) => b.k)) < TRAIT_RULE.minBestAlive) return `Not yet: no group has ${TRAIT_RULE.minBestAlive} tokens that ever had a real market.`;
  const p = shown.map((b) => b.pct ?? 0);
  const rising = p.every((v, i) => i === 0 || v > p[i - 1]), falling = p.every((v, i) => i === 0 || v < p[i - 1]);
  const phrase = (b: TraitBand) => DEV_PHRASE[b.label] ?? `held ${b.label}`;
  /* the shares, highest first: "Tokens whose developer held over 5% ever had a real market 10% of the time; those whose
   * developer held nothing, 6.8%; and those whose developer held up to 5%, only 3.2%" */
  const sorted = [...shown].sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  const ranked = sorted.map((b, i) => (i === 0 ? `Tokens whose developer ${phrase(b)} ever had a real market ${pc(b.pct ?? 0)} of the time`
    : `${i === sorted.length - 1 && sorted.length > 2 ? "and " : ""}those whose developer ${phrase(b)}, ${i === sorted.length - 1 && (b.pct ?? 0) < (sorted[0].pct ?? 0) ? "only " : ""}${pc(b.pct ?? 0)}`)).join("; ");
  if ((rising || falling) && Math.min(...shown.map((b) => b.k)) >= TRAIT_RULE.minBestAlive) {
    const inOrder = shown.map((b) => `${pc(b.pct ?? 0)} when the developer ${phrase(b)}`).join(", ");
    return `Yes: the more the developer held at launch, the ${rising ? "more" : "less"} often pump.fun tokens ever had a real market (${inOrder}).`;
  }
  return `${rising || falling ? "Not clearly yet" : "Not clearly"}. ${ranked}.`;
}

function Cards({ hours, def, rows, liquidity, traits, doubles }: { hours: HourData; def: string; rows: LotteryRow[]; liquidity: PoolLiquidity; traits: Traits; doubles: string | null }) {
  const dev = traits.traits.find((t) => t.id === "dev");
  const devShown = dev ? dev.bands.filter((b) => b.n >= TRAIT_RULE.minBand) : [];
  const after = rows.filter((l) => l.after && l.after.measured > 0);
  const levels = rows[0]?.reached.map((r) => r.multiple) ?? [];
  return (
    <>
      <section className="dz-panel dz-block">
        <LaunchHour data={hours} def={def} head={<><h3>Does the launch hour matter?</h3><span className="mono">{`pump.fun · UTC · ${defLabel(def)}`}</span></>} />
      </section>
      {after.length > 0 && (
        <section className="dz-panel dz-block">
          <div className="dz-block-head"><h3>Does the price keep rising after graduation?</h3><Info text={`Graduates only: the peak after graduation against the first price on the new pool. k of n: graduates that reached that multiple. A row needs ${MIN_AFTER} graduates; a dimmed row has fewer so far.`} /></div>
          <p className="dz-lead">{afterSentence(rows)}{doubles ? ` ${doubles}` : ""}</p>
          <div className="tbl-scroll"><table className="table od-after" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Launchpad</th><th style={{ textAlign: "right" }}>Graduates</th>{levels.map((m) => <th key={m}>{`${m.toLocaleString("en-US")}×`}</th>)}</tr></thead>
            <tbody>{after.map((l) => {
              const a = l.after!, liq = EMPTY_POOLS.includes(l.launchpads[0]) ? liquidity[l.launchpads[0]] : undefined;
              const few = a.measured < MIN_AFTER;
              const tip = [few ? `Fewer than ${MIN_AFTER} graduates so far.` : "", liq && liq.median !== null ? `New pools are nearly empty (median liquidity ${fmtLiquidity(liq.median)}, n=${big(liq.known)} graduates with a known liquidity), so these peaks can rarely be sold.` : ""].filter(Boolean).join(" ");
              return (
                <tr key={l.launchpads.join()} style={{ cursor: "default" }} data-few={few || undefined}>
                  <td><span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><LaunchpadLabel id={l.launchpads[0]} size={13} />{tip ? <Info text={tip} /> : null}</span></td>
                  <td style={{ textAlign: "right" }}>{big(a.measured)}</td>
                  {few ? levels.map((m) => <td key={m} className="od-after-none">–</td>) : a.reached.map((r) => <td key={r.multiple}>{kOfN(r.k, r.n)}</td>)}
                </tr>
              );
            })}</tbody>
          </table></div>
        </section>
      )}
      {dev && (
        <section className="dz-panel dz-block">
          <div className="dz-block-head"><h3>Does it matter how much the developer holds?</h3><Info text={`Share of the supply in the developer's wallet at launch (CoinGecko Token Info), pump.fun, ever had a real market; a group needs ${TRAIT_RULE.minBand} tokens. With all launchpads together the order of the groups is not the same, so this trait is not used as a finding elsewhere. Association, not cause.`} /><span className="mono">{`n=${big(traits.eligible)} pump.fun · ${defLabel(def)}`}</span></div>
          <p className="dz-lead">{devSentence(dev.bands)}</p>
          {devShown.length ? <Bars rows={devShown.map((b) => ({ key: b.label, label: `Developer held ${b.label === "Over 5%" ? "over 5%" : b.label}`, pct: b.pct ?? 0, k: b.k, n: b.n }))} /> : <p className="od-one">{`No group has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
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
