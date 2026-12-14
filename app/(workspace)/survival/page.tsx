import type { Metadata } from "next";
import { siteUrl } from "@/lib/site";
import { cookies } from "next/headers";
import { EmbedButton } from "@/components/EmbedButton";
import { Faq } from "@/components/Faq";
import { FunnelBars, KillZone, SurvivalCurves, type DCurve } from "@/components/SurvivalDesign";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { defFrom } from "@/lib/server/overview";
import { atHours, curveEnd, leanCurve, curvesSentence, fmtHours, pct, survival } from "@/lib/server/survival";
import { MIN_ALIVE, observedFor, tooFew } from "@/lib/core/best";
import { DEFINITIONS, defLabel } from "@/lib/core/survival-rules";
import { launchpadName } from "@/lib/launchpads";
import { TIME_RANGES } from "@/lib/time-axis";

export const metadata: Metadata = { title: "Survival" };
export const revalidate = 600;

/*
 * Survival (5 December 2026): the look of Design's "SP Survival"; every panel is a title, at most one short sentence,
 * the chart and one source line. What is needed to read a chart sits in an "i"; everything else is in the questions at
 * the foot, with the numbers from the cache.
 */

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
type Extra = { funnelAll?: { launched: number; stages: Array<{ id: string; label: string; k: number; pct: number | null }> } };
type Week = { capturedDays?: number; everAlive: { pct: number | null }; alive1h: { pct: number | null; shown?: boolean }; medianLifeHours: number | null };
type EarlyCurve = { launchpad: string; everK?: number; everGraduated?: number; aliveByHour?: Record<number, number>; points: Array<{ hours: number }> };
const sh = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v >= 10 ? `${v.toFixed(0)}%` : `${v.toFixed(1)}%`);

function Kpi({ label, value, sub, n, tone, info, delta }: { label: string; value: string; sub: string; n: string; tone?: "down" | "acc"; info?: string; delta?: React.ReactNode }) {
  return (
    <div className="dz-kpi" data-tone={tone}>
      <span className="dz-kpi-label">{label}{info && <Info text={info} />}</span>
      <span className="dz-kpi-value">{value}</span>
      {delta}
      <span className="dz-kpi-foot"><span>{sub}</span><span className="mono">{n}</span></span>
    </div>
  );
}

export default async function SurvivalPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [d, wk] = await Promise.all([survival(def), cached<{ current: Week; previous: Week }>(`weekly:${def}`)]);
  if (!d) return <div className="content"><h1 className="page-title">Survival</h1><p className="section-note">No computed data yet: the daily job has not filled the cache.</p></div>;
  const x = d as typeof d & Extra;
  const k = d.killZone.all;
  const rule = DEFINITIONS[def];
  /* null where fewer than MIN_ALIVE tokens are alive at that age (lib/core/best.ts): the card shows "–" and how many */
  /* 12 December 2026 (Matej): the fourth KPI is 7 d again, as plain counts only: of the new tokens read at least 7 d
   * after launch (time to reach it, whatever happened), k were alive at 7 d. No share and no "1 in N" (MIN_ALIVE rule). */
  const a1 = atHours(d.all, 1), a24 = atHours(d.all, 24);
  const p7 = (d.all as typeof d.all & { plain?: Record<number, [number, number]> }).plain?.[168] ?? null;
  const soFar = (h: number) => d.all.aliveSoFar?.[h] ?? 0;
  const c1 = k.conditional24h.find((c) => c.x === 1)!;
  const median = k.deathQuartilesAmongAlive[1];
  const seen = d.all.observedHours !== undefined ? observedFor(d.all.observedHours) : null;
  const leads = Object.fromEntries(TIME_RANGES.map((h) => [h, curvesSentence(d, h)]));
  const n = (d.launches ?? d.pools).toLocaleString("en-US");
  /* week over week only when both weeks are whole weeks of daily capture; until then nothing is shown */
  const ww = wk && wk.current.capturedDays === 7 && wk.previous.capturedDays === 7 ? wk : null;
  const delta = (now: number | null | undefined, then: number | null | undefined, unit: "pts" | "h") => {
    if (!ww || now === null || now === undefined || then === null || then === undefined) return null;
    const dv = now - then;
    return <span className={`dz-kpi-delta ${dv >= 0 ? "up" : "down"}`}>{dv >= 0 ? "▲" : "▼"} {Math.abs(dv).toFixed(1)} {unit} w/w</span>;
  };
  /* launchpads whose line ends by 3 h although they have tokens that ever had a real market, nearly all graduated */
  const early = (d.curves as unknown as EarlyCurve[]).filter((c) => (c.everK ?? 0) >= MIN_ALIVE && (c.points.at(-1)?.hours ?? 0) <= 3 && (c.everGraduated ?? 0) / (c.everK ?? 1) >= 0.8);
  const rows = k.conditional24h.filter((c) => c.p24GivenX !== null);
  const fa = x.funnelAll;
  const floor = k.floorMinutes ?? rule.minTrades;

  const faq = [
    { q: "What does “alive” mean?", a: <p>{`A token counts as alive while it has a real market: under the ${defLabel(def)} definition, at least $${rule.minVolumeUsd.toLocaleString("en-US")} of volume and ${rule.minTrades} traded minutes in the past 24 hours, still trading at its hourly pace. Its lifetime runs from launch to its last real trade. Switch the definition in the sidebar.`}</p> },
    { q: "Why do some lines stop early?", a: <p>{`A point is drawn only where at least ${MIN_ALIVE} sampled tokens of that launchpad are still alive and observed at that age; fewer would make the share one token's luck. The daily capture started on 1 Dec 2026, so the lines grow every day (${seen ?? "only days of data"}). All launches: ${curveEnd(d.all) || "the full week is shown"}. The ring marks where a line ends.`}</p> },
    ...early.map((c) => ({ q: `Why do ${launchpadName(c.launchpad)} tokens die so fast?`, a: <p>{`Of ${launchpadName(c.launchpad)} tokens in our sample, ${c.everK} ever had a real market, and ${(c.everGraduated ?? 0).toLocaleString("en-US")} of them had graduated. Trading peaks around graduation and stops soon after: ${c.aliveByHour?.[1] ?? 0} were still alive at 1 h and ${c.aliveByHour?.[3] ?? 0} at 3 h, so its line ends near 1 h.`}</p> })),
    { q: "Why is PumpSwap not shown as its own row?", a: <p>Most new PumpSwap pools in our sample are not graduated pump.fun tokens: other tokens open pools there too. So the sample of new PumpSwap pools is not a cohort of graduates, and it has no line here. Graduation is measured directly from the tokens we follow, on the Launchpads page.</p> },
    { q: "What does “k of n” and the 95% interval mean?", a: <p>k of n is how many tokens counted (k) out of how many could have (n). The 95% interval is the range the true share most likely sits in, given only n tokens; a small n gives a wide range. Shares that mix launchpads are weighted by how many tokens each launchpad launches, so pump.fun counts as much as it launches.</p> },
    { q: "Why can no death in the first minutes be seen?", a: <p>{`Trades are counted as traded minutes, so a token needs ${floor} traded minutes before it can count as alive. A death before about ${floor} minutes therefore looks like “never alive”; those kill-zone bars are hatched.`}</p> },
    { q: "Where does the data come from?", a: <p>Every day we take a random sample of the new tokens CoinGecko indexed on each launchpad in the previous 24 hours, starting on 1 Dec 2026, and read each pool&apos;s minute candles (CoinGecko on-chain minute OHLCV). Shares that mix launchpads are weighted by launches, so a launchpad counts as much as it launches. New PumpSwap pools are left out: most are not graduated pump.fun tokens. An earlier one-off rebuild of 23–30 Nov read tokens days after launch, so it is kept but used in no number.</p> },
  ];

  return (
    <div className="content dz">
      <header className="page-head">
        <div>
          <h1 className="dz-title">Survival</h1>
          <p className="dz-sub">How long new Solana tokens keep a real market, when they die, and how few make it through the funnel.</p>
        </div>
      </header>

      <div className="dz-section-head">
        <h2>Survival Overview</h2><span className="live-dot">LIVE</span>
        <span className="mono">n={n} · {defLabel(def)} · launched {date(d.days.first)}–{date(d.days.last)}</span>
      </div>

      <div className="dz-panel">
        <div className="dz-kpis">
          <Kpi label="Ever alive" value={`${d.all.everAlivePct.toFixed(1)}%`} sub={`${defLabel(def)} definition`} n={`n=${n}`} info="Share of new tokens that met the definition in at least one 24 h window, weighted by launches." delta={delta(wk?.current.everAlive.pct, wk?.previous.everAlive.pct, "pts")} />
          <Kpi label="Alive at 1 h" value={a1 ? pct(a1.survival) : "–"} sub={a1 ? `${(a1.backing?.alive ?? a1.atRisk).toLocaleString("en-US")} tokens alive` : tooFew(soFar(1))} n={`n=${n}`} delta={delta(wk?.current.alive1h.pct, wk?.previous.alive1h.pct, "pts")} />
          <Kpi label="Alive at 24 h" value={a24 ? pct(a24.survival) : "–"} sub={a24 ? `${(a24.backing?.alive ?? a24.atRisk).toLocaleString("en-US")} tokens alive` : tooFew(soFar(24))} n={`n=${n}`} />
          <Kpi label="Alive at 7 d" value={p7 && p7[1] ? `${p7[0].toLocaleString("en-US")} of ${p7[1].toLocaleString("en-US")}` : "–"} sub={p7 && p7[1] ? "tokens old enough" : "none 7 days old yet"} n=""
            info={p7 && p7[1] ? `${p7[0] ? "Only" : "None of the"} ${p7[0] ? `${p7[0].toLocaleString("en-US")} of ` : ""}${p7[1].toLocaleString("en-US")} tokens old enough lived 7 days. Old enough: read at least 7 days after launch, whatever happened to them; plain counts, all launchpads except PumpSwap.` : undefined} />
          <Kpi tone="down" label="Median lifetime" value={fmtHours(median)} sub={median !== null ? "among tokens ever alive" : `not reached with ${MIN_ALIVE} alive yet`} n={`n=${k.everAlive.toLocaleString("en-US")}`} info="Among new tokens that ever had a real market: the age by which half of them were dead (Kaplan–Meier, tokens still alive count as alive; weighted by launches). Shown when at least 5 tokens are still alive at that age." delta={delta(wk?.current.medianLifeHours, wk?.previous.medianLifeHours, "h")} />
          <Kpi tone="acc" label="Alive 1 h → 24 h" value={c1.p24GivenX !== null ? pct(c1.p24GivenX) : "–"} sub={c1.p24GivenX !== null ? "of tokens alive at 1 h" : tooFew(k.alive24 ?? 0)} n={`n=${(c1.atRiskAtX ?? 0).toLocaleString("en-US")}`} info="Of the new tokens alive at 1 h, the share alive at 24 h (Kaplan–Meier, weighted by launches). Shown when at least 5 tokens are alive at 24 h." />
        </div>

        <div className="dz-block">
          <SurvivalCurves curves={d.curves.map(leanCurve) as unknown as DCurve[]} leads={leads}
            head={<><h3>Survival curves by launchpad</h3><Info text={`Share of each launchpad's sampled tokens still alive by hours since launch (Kaplan–Meier, weighted by launches). A point needs at least ${MIN_ALIVE} tokens alive and observed at that age; the ring marks where a line ends. A line ends where fewer than ${MIN_ALIVE} of that launchpad's tokens are still alive: most have died by then, and the younger ones have not reached that age yet. “Observed” counts the tokens whose state at that age is known; the rest of n had not reached that age at their last read and were still alive then. Base: n counts every launch in our daily samples, whatever its age at our last read (Odds, Launchpads and the Graduation theater each use a narrower base, named in their own “i”).`} /><span className="mono">n={d.pools.toLocaleString("en-US")}</span></>}
            right={<EmbedButton path="/embed/survival" title="Survival curves by launchpad" site={siteUrl()} />} />
        </div>

        <div className="dz-split">
          <div className="dz-block">
            <KillZone bins={k.histogram} deaths={k.deathsObserved} median={median} medianLabel={fmtHours(median)} floorMinutes={floor}
              head={<><h3>Kill zone · time of death</h3><Info text={`Of the tokens that ever had a real market and died, the share that died at each age. The line marks the median lifetime; hatched: below the measurement floor of about ${floor} min; dashed: fewer than ${MIN_ALIVE} tokens alive at that age yet.`} /><span className="mono">n={k.deathsObserved} deaths · {k.everAlive} ever alive</span></>}
              lead={median !== null ? `Half of the new tokens that ever had a real market were dead within ${fmtHours(median)}.` : null} />
          </div>
          <div className="dz-block">
            <div className="dz-block-head"><h3>Token life funnel</h3><Info text={`Bars on a log scale. The numbers in them are tokens we saw alive at that age; fewer tokens have been watched for 3 or 7 days, so the counts fall faster than the shares, and their ratio is not the step’s survival. Both % columns are the same Kaplan–Meier estimate, weighted by launches: “of all launches”, and “of previous step” = that share divided by the one above it. A stage needs ${MIN_ALIVE} tokens alive. Graduation is not a stage: a graduated token can be dead.`} /><span className="mono">n={(fa?.launched ?? 0).toLocaleString("en-US")} launches</span></div>
            {fa && <p className="dz-lead">{`Of ${fa.launched.toLocaleString("en-US")} new tokens, ${sh(fa.stages.find((s) => s.id === "ever")?.pct)} ever had a real market.`}</p>}
            {fa && <FunnelBars launched={fa.launched} stages={fa.stages} />}
          </div>
        </div>
      </div>

      <section className="dz-panel dz-hour">
        <span className="dz-hour-big">{c1.p24GivenX !== null ? pct(c1.p24GivenX) : "–"}</span>
        <div className="dz-hour-text">
          <h3>{c1.p24GivenX !== null ? `Alive at 1 h → ${pct(c1.p24GivenX)} alive at 24 h` : "Alive at 1 h → alive at 24 h"}</h3>
          <p className="dz-lead">{c1.p24GivenX !== null && k.p24 !== null ? `Of the new tokens still alive one hour after launch, ${pct(c1.p24GivenX)} are alive at 24 h, against ${pct(k.p24)} of all new tokens from launch.` : `Not shown yet: ${tooFew(k.alive24 ?? 0)} at 24 h.`}</p>
          <span className="src">{c1.atRiskAtX} alive at 1 h · {defLabel(def)}</span>
        </div>
        {rows.length > 0 && (
          <div className="tbl-scroll"><table className="table" style={{ width: "auto", fontSize: 12.5 }}>
            <thead><tr><th>If alive at</th><th>Alive at 24 h</th><th>n</th><th style={{ color: "var(--dim)", fontWeight: 400 }}>vs launch<Info text="Alive at 24 h if alive at that hour, divided by alive at 24 h from launch. Every token alive at 24 h was alive at that hour, so this is 1 ÷ the share alive then: it follows from the curve and is not a separate finding." /></th></tr></thead>
            <tbody>{rows.map((c) => (<tr key={c.x} style={{ cursor: "default" }}><td>{c.x} h</td><td style={{ textAlign: "left" }}><b>{pct(c.p24GivenX!)}</b></td><td>{c.atRiskAtX}</td><td style={{ color: "var(--dim)" }}>{c.times !== null ? `${c.times.toFixed(1)}×` : "–"}</td></tr>))}</tbody>
          </table></div>
        )}
      </section>

      <Faq title="About Survival" items={faq} />
    </div>
  );
}
