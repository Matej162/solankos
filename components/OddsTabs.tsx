"use client";
import { useState } from "react";
import { LaunchpadLabel } from "@/components/LaunchpadMark";
import { Info, Tooltip } from "@/components/Tooltip";
import { LaunchHour } from "@/components/OddsParts";
import { GT_SCORE_TEXT, gapText, noGapText, traitCompare, traitOneBand, TRAIT_RULE, type TraitBand } from "@/lib/core/odds";
import { wilsonCI } from "@/lib/core/outlook";
import { pcOf } from "@/lib/core/insight";
import { fmtLiquidity } from "@/lib/core/liquidity";
import { launchpadName } from "@/lib/launchpads";
import { defLabel } from "@/lib/core/survival-rules";
import type { Chasing, LotteryRow, PoolLiquidity, Reach, Traits } from "@/components/OddsDesign";

/*
 * The lower part of Odds (12 December 2026, Matej; structure proposed in the report of 12 December): three tabs, each
 * one sentence + one chart + an "i" with its base, then a closed "More". Every number comes from the existing cache
 * (chasing, traits, lottery, launch hour); the sentences are built from it, nothing is typed in by hand.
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

type Tab = "late" | "traits" | "launchpad";
const TABS: Array<[Tab, string, string]> = [["late", "Does buying late pay?", "Buying late"], ["traits", "What goes with survival?", "Survival traits"], ["launchpad", "Which launchpad?", "Launchpads"]];

/** One horizontal bar: label, bar on a shared scale, share, "k of n" (the trait rows' look). */
function Bar({ label, pct, k, n, max, best, tip }: { label: React.ReactNode; pct: number; k: number; n: number; max: number; best?: boolean; tip?: React.ReactNode }) {
  const count = <span className="mono">{kOfN(k, n)}</span>;
  return (
    <div className="od-band" data-wide>
      <span>{label}</span>
      <span className="od-track"><span className="od-bar" data-best={best || undefined} style={{ width: `${Math.max(0.5, (pct / max) * 100)}%` }} /></span>
      <b>{pc(pct)}</b>
      {tip ? <Tooltip text={tip}><span tabIndex={0}>{count}</span></Tooltip> : count}
    </div>
  );
}

/* ---------- 1) Does buying late pay? (Chasing the pump) ---------- */
function Late({ data, launches }: { data: Chasing; launches?: Chasing }) {
  const [who, setWho] = useState<"pump" | "all">("pump");
  const c = who === "all" && launches ? launches : data;
  const name = who === "all" && launches ? "New" : "pump.fun";
  const band = (label: string) => c.bands.find((b) => b.label === label)!;
  const up = band("2–5×"), down = band("Under 1×");
  const cmp = traitCompare([up, down], "ever");
  const shown = [up, down].filter((b) => b.n >= TRAIT_RULE.minBand);
  const max = Math.max(...shown.map((b) => b.pct ?? 0), 0.1) * 1.08;
  const both = shown.length === 2;
  const lead = both && cmp.bestAlive >= TRAIT_RULE.minBestAlive
    ? `${name} tokens already 2–5× above their first price doubled again ${pc(up.pct ?? 0)} of the time; tokens below it, ${pc(down.pct ?? 0)}${ratioOk(cmp.gap, cmp.worstAlive ?? 0) ? ` (${about(cmp.gap!)} as often)` : ""}.`
    : `No clear difference yet between ${name} tokens up 2–5× at entry and those below their first price: a band needs ${TRAIT_RULE.minBand} tokens and ${TRAIT_RULE.minBestAlive} doubles in both.`;
  return (
    <>
      <div className="dz-block-head">
        <p className="dz-lead" style={{ flex: "1 1 320px" }}>{lead}<Info text={`Bands by how far the price rose from the first trade (minute 0–1) to our entry, the volume-weighted price of minutes 5–15. Outcome: the price doubled again from the entry while the token was still on its launch curve (a peak that held two traded minutes); doubles at graduation and after it are not counted. k of n: tokens that doubled of the tokens in the band${c.weighted ? "; shares weighted by launches" : ""}. Tokens that graduated before minute 15 are left out. ${c.weighted ? "All launchpads except PumpSwap" : "pump.fun"}, n=${big(c.measured)}. A correlation, not advice: a price that already rose is not a reason to buy.`} /></p>
        {launches && <span className="dz-head-right"><span className="dz-seg"><button data-on={who === "pump"} onClick={() => setWho("pump")}>pump.fun</button><button data-on={who === "all"} onClick={() => setWho("all")}>All launchpads</button></span></span>}
      </div>
      <div className="od-tab-chart">
        {shown.length ? shown.map((b) => <Bar key={b.label} label={b.label === "2–5×" ? "2–5× above first price" : "below first price"} pct={b.pct ?? 0} k={b.k} n={b.n} max={max} best={b === up && cmp.gap !== null} />)
          : <p className="od-one">{`No band has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
      </div>
    </>
  );
}

/* ---------- 2) What goes with survival? (GT Score, then the other traits that pass the rule) ---------- */
const TRAIT_NAME: Record<string, string> = { socials: "Socials", early: "Early trading", gt: "GT Score", dev: "Developer wallet share" };
const GT_PHRASE: Record<string, string> = { "Under 40": "under 40", "40–70": "of 40–70", "70 or higher": "of 70 or higher" };
type Trait = Traits["traits"][number];

function TraitsTab({ traits, def }: { traits: Traits; def: string }) {
  const gt = traits.traits.find((t) => t.id === "gt");
  const c = gt ? traitCompare(gt.bands, "ever") : null;
  const shown = gt ? gt.bands.filter((b) => b.n >= TRAIT_RULE.minBand) : [];
  const hidden = gt ? gt.bands.filter((b) => b.n > 0 && b.n < TRAIT_RULE.minBand) : [];
  const max = Math.max(...shown.map((b) => b.pct ?? 0), 0.1) * 1.08;
  const lead = c && c.best && c.worst && c.bestAlive >= TRAIT_RULE.minBestAlive
    ? ratioOk(c.gap, c.worstAlive ?? 0)
      ? `pump.fun tokens with a GT Score ${GT_PHRASE[c.best.label] ?? c.best.label} were ${about(c.gap!)} as likely to ever have a real market as those ${GT_PHRASE[c.worst.label] ?? c.worst.label}.`
      : `pump.fun tokens with a GT Score ${GT_PHRASE[c.best.label] ?? c.best.label} ever had a real market ${pc(c.best.pct ?? 0)} of the time; those ${GT_PHRASE[c.worst.label] ?? c.worst.label}, ${pc(c.worst.pct ?? 0)}.`
    : `No clear difference by GT Score yet: a band needs ${TRAIT_RULE.minBand} tokens and the better one ${TRAIT_RULE.minBestAlive} ever alive.`;
  /* the other traits (developer share goes to More): listed when both bands compared are shown and the better one has
   * the rule's minimum alive; a ratio only with MIN_LOWER_FOR_RATIO hits in the lower band */
  const others = traits.traits.filter((t) => t.id !== "gt" && t.id !== "dev" && !traitOneBand(t.bands)).map((t: Trait) => ({ t, c: traitCompare(t.bands, "ever") }))
    .filter(({ c: x }) => x.best && x.worst && x.bestAlive >= TRAIT_RULE.minBestAlive);
  const OUT: Record<string, string> = { socials: "ever alive", early: "alive a day later" };
  return (
    <>
      <p className="dz-lead">{lead}<Info text={`${GT_SCORE_TEXT} Here: pump.fun tokens whose Token Info was read within 24 h of launch, each followed for at least 24 h (n=${big(traits.eligible)}, ${defLabel(def)} definition). k of n: tokens that ever had a real market of the tokens in the band. A band needs ${TRAIT_RULE.minBand} tokens${hidden.length ? `; ${hidden.map((b) => `${b.label} (n=${big(b.n)})`).join(", ")} not shown` : ""}. Association, not cause.`} /></p>
      <div className="od-tab-chart">
        {shown.length ? shown.map((b) => <Bar key={b.label} label={`GT Score ${b.label.toLowerCase()}`} pct={b.pct ?? 0} k={b.k} n={b.n} max={max} best={c?.best === b && c.gap !== null} />)
          : <p className="od-one">{`No GT Score band has ${TRAIT_RULE.minBand} tokens yet.`}</p>}
      </div>
      {others.length > 0 && (
        <ul className="od-tab-list">
          {others.map(({ t, c: x }) => (
            <li key={t.id}>
              <b>{TRAIT_NAME[t.id] ?? t.label}</b>
              <span className="mono">{`${x.best!.label} ${kOfN(x.best!.k, x.best!.n)} vs ${x.worst!.label.toLowerCase()} ${kOfN(x.worst!.k, x.worst!.n)}${ratioOk(x.gap, x.worstAlive ?? 0) ? ` · ${about(x.gap!)}` : ""}`}</span>
              <Info text={`${OUT[t.id] ?? "ever alive"}; ${t.id === "socials" ? `links in Token Info when the token was captured, stored from ${t.since ?? "7 Dec"} on` : t.id === "early" ? "minutes with a trade among the first 15 after launch; tokens read at least 25 h after launch" : ""}. ${x.gap !== null && !ratioOk(x.gap, x.worstAlive ?? 0) ? `No ratio: the lower band has only ${x.worstAlive} hits.` : x.gap === null ? (noGapText(x, big) ?? "no clear difference yet") : ""}`} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------- 3) Which launchpad? (2× by launchpad; 10×, 100×, 1,000× in the tooltip) ---------- */
function LaunchpadTab({ rows }: { rows: LotteryRow[] }) {
  const two = (l: LotteryRow) => l.reached.find((r) => r.multiple === 2)!;
  const list = rows.filter((l) => l.measured > 0).map((l) => ({ l, r: two(l), ci: wilsonCI(two(l).k, two(l).n) })).sort((a, b) => b.r.k / b.r.n - a.r.k / a.r.n);
  const max = Math.max(...list.map((x) => (x.r.k / x.r.n) * 100), 0.1) * 1.08;
  /* "clearly beats" (12 December 2026): the top launchpad's 95% interval lies above every other one's; the 2× shares
   * carry no capture-window weight, so the best-launchpad rule (lib/core/best.ts) cannot be checked here */
  const top = list[0];
  const clear = top && top.r.k >= TRAIT_RULE.minBestAlive && list.slice(1).every((x) => top.ci.low > x.ci.high);
  const lead = !list.length ? "No measured launches yet." : clear
    ? `${launchpadName(top.l.launchpads[0])} doubles most often: ${pc((top.r.k / top.r.n) * 100)} of its tokens reached 2×, clearly more than any other launchpad.`
    : "No launchpad clearly beats the others at 2×.";
  const tip = (l: LotteryRow) => l.reached.filter((r) => r.multiple !== 2).map((r: Reach) => `${r.multiple.toLocaleString("en-US")}×: ${kOfN(r.k, r.n)}`).join(" · ");
  return (
    <>
      <p className="dz-lead">{lead}<Info text="Each bar: the share of a launchpad's measured tokens that reached 2× their price in minutes 5–15, counting only peaks before graduation; k of n beside it. Measured: still traded in minutes 5–15. Plain counts, not weighted. “Clearly” means the top launchpad's 95% interval lies above every other one's. Hover the counts for 10×, 100× and 1,000×." /></p>
      <div className="od-tab-chart">
        {list.map(({ l, r }) => <Bar key={l.launchpads[0]} label={<LaunchpadLabel id={l.launchpads[0]} size={13} />} pct={(r.k / r.n) * 100} k={r.k} n={r.n} max={max} best={clear && l === top.l} tip={tip(l)} />)}
      </div>
    </>
  );
}

/* ---------- More (closed): launch hour, after graduation, developer share, doubles at graduation ---------- */
type HourData = Parameters<typeof LaunchHour>[0]["data"];
const MIN_AFTER = 10;
const EMPTY_POOLS = ["meteora-dbc", "bags-fm"];

function More({ hours, def, rows, liquidity, traits, doubles }: { hours: HourData; def: string; rows: LotteryRow[]; liquidity: PoolLiquidity; traits: Traits; doubles: string | null }) {
  const dev = traits.traits.find((t) => t.id === "dev");
  const dc = dev ? traitCompare(dev.bands, "ever") : null;
  const devShown = dev ? dev.bands.filter((b) => b.n >= TRAIT_RULE.minBand) : [];
  const devMax = Math.max(...devShown.map((b) => b.pct ?? 0), 0.1) * 1.08;
  const after = rows.filter((l) => l.after && l.after.measured > 0);
  const levels = rows[0]?.reached.map((r) => r.multiple) ?? [];
  return (
    <details className="od-details od-more">
      <summary className="mono">More: launch hour, after graduation, developer share</summary>
      <div className="dz-block" style={{ padding: "14px 0 0" }}>
        <LaunchHour data={hours} def={def} head={<><h3>Launch hour</h3><Info text="Share of pump.fun tokens ever alive by the UTC hour they launched, with a test of whether the hour matters at all." /><span className="mono">{`pump.fun · UTC · ever alive · ${defLabel(def)}`}</span></>} />
      </div>
      {after.length > 0 && (
        <div className="dz-block" style={{ padding: "18px 0 0", borderTop: "1px solid var(--line)" }}>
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
        </div>
      )}
      {dev && dc && (
        <div className="dz-block" style={{ padding: "18px 0 0", borderTop: "1px solid var(--line)" }}>
          <div className="dz-block-head"><h3>Developer wallet share</h3><Info text={`Share of the supply in the developer's wallet at launch (CoinGecko Token Info), pump.fun, ever alive; a band needs ${TRAIT_RULE.minBand} tokens. With all launchpads together the order of the bands is not the same, so this trait is not used as a finding. Association, not cause.`} /><span className="mono">{`n=${big(traits.eligible)} pump.fun · ${defLabel(def)}`}</span></div>
          <div className="od-tab-chart">{devShown.map((b: TraitBand) => <Bar key={b.label} label={`${b.label} held`} pct={b.pct ?? 0} k={b.k} n={b.n} max={devMax} />)}</div>
        </div>
      )}
    </details>
  );
}

export function OddsTabs({ chasing, chasingLaunches, traits, rows, hours, def, liquidity = {}, doubles }: { chasing?: Chasing; chasingLaunches?: Chasing; traits: Traits; rows: LotteryRow[]; hours: HourData; def: string; liquidity?: PoolLiquidity; doubles: string | null }) {
  const [tab, setTab] = useState<Tab>(chasing ? "late" : "traits");
  const tabs = TABS.filter(([id]) => id !== "late" || chasing);
  return (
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
        {tab === "launchpad" && <LaunchpadTab rows={rows} />}
      </div>
      <More hours={hours} def={def} rows={rows} liquidity={liquidity} traits={traits} doubles={doubles} />
    </section>
  );
}
