import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { EmbedButton } from "@/components/EmbedButton";
import { FunnelBars, KillZone, SurvivalCurves, type DCurve } from "@/components/SurvivalDesign";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { defFrom } from "@/lib/server/overview";
import { atHours, curveEnd, curvesSentence, fmtHours, killZoneSentence, pct, survival } from "@/lib/server/survival";
import { MIN_ALIVE, observedFor, tooFew } from "@/lib/core/best";
import { launchpadName } from "@/lib/launchpads";

export const metadata: Metadata = { title: "Survival" };
export const revalidate = 600;

/*
 * Survival (5 December 2026): the look of Design's "SP Survival", the numbers and rules ours (daily captures only, a
 * number only with MIN_ALIVE tokens alive behind it, k of n, PumpSwap from graduation).
 */

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
type Share = { k: number; n: number; pct: number | null; low: number | null; high: number | null };
type Extra = {
  funnelAll?: { launched: number; stages: Array<{ id: string; label: string; k: number; pct: number | null }> };
  firstHour?: { alive1h: Share; rest: Share; times: number | null };
};
type Week = { capturedDays?: number; everAlive: { pct: number | null }; alive1h: { pct: number | null; shown?: boolean }; medianLifeHours: number | null };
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
  /* null where fewer than MIN_ALIVE tokens are alive at that age (lib/core/best.ts): the card shows "–" and how many */
  const a1 = atHours(d.all, 1), a24 = atHours(d.all, 24), a7 = atHours(d.all, 168);
  const soFar = (h: number) => d.all.aliveSoFar?.[h] ?? 0;
  const c1 = k.conditional24h.find((c) => c.x === 1)!;
  const median = k.deathQuartilesAmongAlive[1];
  const seen = d.all.observedHours !== undefined ? observedFor(d.all.observedHours) : null;
  const sentence = curvesSentence(d);
  const kz = killZoneSentence(k, def);
  const n = (d.launches ?? d.pools).toLocaleString("en-US");
  /* week over week only when both weeks are whole weeks of daily capture; until then nothing is shown */
  const ww = wk && wk.current.capturedDays === 7 && wk.previous.capturedDays === 7 ? wk : null;
  const delta = (now: number | null | undefined, then: number | null | undefined, unit: "pts" | "h") => {
    if (!ww || now === null || now === undefined || then === null || then === undefined) return null;
    const dv = now - then;
    return <span className={`dz-kpi-delta ${dv >= 0 ? "up" : "down"}`}>{dv >= 0 ? "▲" : "▼"} {Math.abs(dv).toFixed(unit === "pts" ? 1 : 1)} {unit === "pts" ? "pts" : "h"} w/w</span>;
  };
  /* launchpads whose line ends by 3 h although they have tokens that ever had a real market: say why */
  const early = d.curves.filter((c) => c.launchpad !== "pumpswap").map((c) => c as typeof c & { everK?: number; everGraduated?: number })
    .filter((c) => (c.everK ?? 0) >= MIN_ALIVE && (c.points.at(-1)?.hours ?? 0) <= 3 && (c.everGraduated ?? 0) / (c.everK ?? 1) >= 0.8);
  const fh = x.firstHour;
  const fa = fh?.alive1h, fr = fh?.rest;
  const ci = (s?: Share) => (s && s.low !== null && s.high !== null ? `95% CI ${s.low.toFixed(0)}–${s.high.toFixed(0)}%` : "");

  return (
    <div className="content dz">
      <header className="page-head">
        <div>
          <h1 className="dz-title">Survival</h1>
          <p className="dz-sub">How long new Solana tokens keep a real market, when they die, and how few make it through the funnel.</p>
        </div>
        <DefinitionBadge value={def} />
      </header>

      <div className="dz-section-head">
        <h2>Survival Overview</h2><span className="live-dot">LIVE</span>
        <span className="mono">n={n} · {def} · launched {date(d.days.first)}–{date(d.days.last)}</span>
      </div>

      <div className="dz-panel">
        <div className="dz-kpis">
          <Kpi label="Ever alive" value={`${d.all.everAlivePct.toFixed(1)}%`} sub={`${def} definition`} n={`n=${n}`} info="Share of new tokens that met the definition in at least one 24 h window, weighted by launches." delta={delta(wk?.current.everAlive.pct, wk?.previous.everAlive.pct, "pts")} />
          <Kpi label="Alive at 1 h" value={a1 ? pct(a1.survival) : "–"} sub={a1 ? `${a1.backing?.alive ?? a1.atRisk} tokens alive` : tooFew(soFar(1))} n={`n=${n}`} delta={delta(wk?.current.alive1h.pct, wk?.previous.alive1h.pct, "pts")} />
          <Kpi label="Alive at 24 h" value={a24 ? pct(a24.survival) : "–"} sub={a24 ? `${a24.backing?.alive ?? a24.atRisk} tokens alive` : tooFew(soFar(24))} n={`n=${n}`} />
          <Kpi label="Alive at 7 d" value={a7 ? pct(a7.survival) : "–"} sub={a7 ? `${a7.backing?.alive ?? a7.atRisk} tokens alive` : tooFew(soFar(168))} n={`n=${n}`} />
          <Kpi tone="down" label="Median lifetime" value={fmtHours(median)} sub={median !== null ? "among tokens ever alive" : `not reached with ${MIN_ALIVE} alive yet`} n={`n=${k.everAlive}`} info="Among new tokens that ever had a real market: the age by which half of them were dead (Kaplan–Meier, tokens still alive count as alive; weighted by launches). Shown when at least 5 tokens are still alive at that age." delta={delta(wk?.current.medianLifeHours, wk?.previous.medianLifeHours, "h")} />
          <Kpi tone="acc" label="Alive 1 h → alive 24 h" value={c1.p24GivenX !== null ? pct(c1.p24GivenX) : "–"} sub={c1.p24GivenX !== null ? "of tokens alive at 1 h" : tooFew(k.alive24 ?? 0)} n={`n=${c1.atRiskAtX}`} info="Of the new tokens alive at 1 h, the share alive at 24 h (Kaplan–Meier, weighted by launches). Shown when at least 5 tokens are alive at 24 h." />
        </div>

        <div className="dz-block">
          <div className="dz-block-head">
            <h3>Survival curves by launchpad</h3><span className="mono">log time · Kaplan–Meier · n={d.pools.toLocaleString("en-US")}</span>
          </div>
          {sentence && <p className="dz-lead">{sentence}</p>}
          <SurvivalCurves curves={d.curves as unknown as DCurve[]} />
          <div className="dz-notes">
            <span>All launches: {curveEnd(d.all) || "the full week is shown"}. A point needs at least {MIN_ALIVE} sampled tokens alive and observed at that age; lines grow as the daily captures age. PumpSwap pools start at graduation, so their line is conditional on graduating.</span>
            {early.map((c) => (
              <span key={c.launchpad}>{launchpadName(c.launchpad)}: {c.everK} tokens ever had a real market and {c.everGraduated} of them graduated; {c.aliveByHour?.[1] ?? 0} were still alive at 1 h and {c.aliveByHour?.[3] ?? 0} at 3 h, so its line ends early: trading stops soon after graduation.</span>
            ))}
            <span className="dz-embed"><EmbedButton path="/embed/survival" title="Survival curves by launchpad" /></span>
          </div>
        </div>

        <div className="dz-split">
          <div className="dz-block">
            <div className="dz-block-head"><h3>Kill zone · time of death</h3><span className="mono">{k.deathsObserved} deaths · {def}</span></div>
            {kz && <p className="dz-lead">{kz}</p>}
            <KillZone bins={k.histogram} deaths={k.deathsObserved} median={median} medianLabel={fmtHours(median)} floorMinutes={k.floorMinutes} />
            <div className="dz-first">
              <span className="dz-first-big">{fh?.times ? `${fh.times.toFixed(0)}×` : "–"}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
                <b>{fh?.times ? `Survive the first hour → ${fh.times.toFixed(0)}× likelier to survive the day` : "Survive the first hour → too few yet to compare"}</b>
                {fa && fr && (
                  <span className="mono">{`alive at 1 h: ${fa.k >= MIN_ALIVE ? sh(fa.pct) : "–"} make the day (${fa.k} of ${fa.n}, ${ci(fa)}) vs ${fr.k >= MIN_ALIVE ? sh(fr.pct) : "–"} of the rest (${fr.k} of ${fr.n}, ${ci(fr)})`}</span>
                )}
                <span className="dz-first-note">Tokens read at least 24 h after launch, weighted by launches. A share needs {MIN_ALIVE} tokens alive at 24 h; the multiplier needs {MIN_ALIVE} in both groups. A lifetime runs from launch to the last real trade, so a token not alive at 1 h never is alive at 24 h: the rest stays at 0 and the multiplier cannot be shown.</span>
              </div>
            </div>
          </div>
          <div className="dz-block">
            <div className="dz-block-head"><h3>Token life funnel</h3><span className="mono">n={(x.funnelAll?.launched ?? 0).toLocaleString("en-US")} · {def}</span></div>
            {x.funnelAll && <p className="dz-lead">Of {x.funnelAll.launched.toLocaleString("en-US")} new tokens sampled, {sh(x.funnelAll.stages.find((s) => s.id === "ever")?.pct)} ever had a real market and {sh(x.funnelAll.stages.find((s) => s.id === "h1")?.pct)} were still alive 1 h after launch.</p>}
            {x.funnelAll && <FunnelBars launched={x.funnelAll.launched} stages={x.funnelAll.stages} />}
            <span className="dz-note">Log-scale bars; numbers in the bars are tokens, shares are weighted by launches; right column: share of the previous stage. A stage needs {MIN_ALIVE} tokens alive. Graduation is not a stage (a graduated token can be dead): see Launchpads.</span>
          </div>
        </div>
      </div>
      <footer className="kpi-sub">New launches on every launchpad except PumpSwap, weighted by launches indexed per launchpad and capture day. Daily captures only{seen ? `, ${seen}` : ""} (from 1 Dec 2026; the first-week rebuild is not used); definitions and limits on the Method page. Data by CoinGecko API.</footer>
    </div>
  );
}
