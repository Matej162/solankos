import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DefinitionToggle } from "@/components/DefinitionToggle";
import { EmbedButton } from "@/components/EmbedButton";
import { Funnel, KillZoneChart, SurvivalPanel } from "@/components/SurvivalParts";
import { Info } from "@/components/Tooltip";
import { defFrom } from "@/lib/server/overview";
import { atHours, curvesSentence, fmtHours, killZoneSentence, pct, survival } from "@/lib/server/survival";

export const metadata: Metadata = { title: "Survival" };
export const revalidate = 600;

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function SurvivalPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const d = await survival(def);
  if (!d) return <div className="content"><h1 className="page-title">Survival</h1><p className="section-note">No computed data yet: the daily job has not filled the cache.</p></div>;
  const k = d.killZone.all;
  const a24 = atHours(d.all, 24)!, a7 = atHours(d.all, 168)!, a1 = atHours(d.all, 1)!;
  const c1 = k.conditional24h.find((c) => c.x === 1)!;
  const sentence = curvesSentence(d);
  const kz = killZoneSentence(k, def);

  return (
    <div className="content">
      <header className="page-head">
        <div>
          <h1 className="page-title">Survival</h1>
          <p className="page-sub">How long new Solana tokens keep a real market, when they die, and how few make it through the funnel.</p>
        </div>
        <DefinitionToggle value={def} />
      </header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head">
          <h2 className="section-title">Survival overview</h2>
          <span className="kicker">Sample n={(d.launches ?? d.pools).toLocaleString("en-US")} launches · {def} · launched {date(d.days.first)}–{date(d.days.last)}</span>
        </div>
        <div className="panel">
          <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
            <div className="kpi"><span className="kicker">Ever alive<Info text="Share of new tokens that met the definition in at least one 24 h window, weighted by launches." /></span><span className="kpi-value">{d.all.everAlivePct.toFixed(1)}%</span><span className="kpi-sub">sample n={(d.launches ?? d.pools).toLocaleString("en-US")}</span></div>
            <div className="kpi"><span className="kicker">Alive at 1 h</span><span className="kpi-value">{pct(a1.survival)}</span><span className="kpi-sub">{a1.atRisk} still observed and alive</span></div>
            <div className="kpi"><span className="kicker">Alive at 24 h</span><span className="kpi-value">{pct(a24.survival)}</span><span className="kpi-sub">{a24.atRisk} still observed and alive</span></div>
            <div className="kpi"><span className="kicker">Alive at 7 d</span><span className="kpi-value">{a7.atRisk > 0 || a7.survival === 0 ? pct(a7.survival) : "–"}</span><span className="kpi-sub">{a7.atRisk < 20 ? `only ${a7.atRisk} observed this long: unreliable` : `${a7.atRisk} observed`}</span></div>
            <div className="kpi"><span className="kicker">Median lifetime<Info text="Among new tokens that ever had a real market: the age by which half of them were dead (Kaplan–Meier, tokens still alive count as alive; weighted by launches)." /></span><span className="kpi-value">{fmtHours(k.deathQuartilesAmongAlive[1])}</span><span className="kpi-sub">{k.deathsObserved} deaths observed</span></div>
            <div className="kpi"><span className="kicker">Alive 1 h → alive 24 h<Info text="Of the new tokens alive at 1 h, the share alive at 24 h (Kaplan–Meier, weighted by launches)." /></span><span className="kpi-value">{Number.isFinite(c1.p24GivenX) ? pct(c1.p24GivenX) : "–"}</span><span className="kpi-sub">{c1.atRiskAtX} alive at 1 h observed</span></div>
          </div>
          <div className="kpi-sub" style={{ padding: "8px 16px" }}>New launches on every launchpad except PumpSwap (its pools are graduated pump.fun tokens), weighted by launches indexed per launchpad and capture day, so pump.fun counts as much as it launches.</div>
        </div>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div className="section-head"><h2 className="section-title">Survival curves by launchpad</h2><span className="kicker">Log time · Kaplan–Meier</span></div>
          <EmbedButton path="/embed/survival" title="Survival curves by launchpad" />
        </div>
        {sentence && <p className="section-note" style={{ margin: 0 }}>{sentence}</p>}
        <SurvivalPanel curves={d.curves} />
        <span className="kpi-sub">A curve ends where no sampled pool of that launchpad is still observed. PumpSwap pools start at graduation, so their curve is conditional on graduating (see Launchpads).</span>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: 22 }}>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Kill zone · time of death</h2><span className="kicker">{k.deathsObserved} deaths · {def}</span></div>
          {kz && <p className="section-note" style={{ margin: 0 }}>{kz}</p>}
          <KillZoneChart bins={k.histogram} deaths={k.deathsObserved} floorMinutes={k.floorMinutes} />
        </section>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Token life funnel</h2><span className="kicker">Sample · {def}</span></div>
          <Funnel rows={d.funnel as never} />
        </section>
      </div>

      <section className="panel panel-pad" style={{ display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 44, fontWeight: 700, background: "var(--sol-gradient)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{pct(c1.p24GivenX)}</span>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1, minWidth: 260 }}>
          <b>Alive at 1 h → {pct(c1.p24GivenX)} alive at 24 h</b>
          <span className="section-note">Of the new tokens still alive one hour after launch, {pct(c1.p24GivenX)} are alive at 24 h ({c1.atRiskAtX} tokens observed), against {pct(k.p24)} of all new tokens from launch (weighted by launches). The table shows the same for tokens alive at 3, 6 and 12 h.</span>
        </div>
        <table className="table" style={{ width: "auto", fontSize: 12.5 }}>
          <thead><tr><th>If alive at</th><th>Alive at 24 h</th><th>n</th><th style={{ color: "var(--dim)", fontWeight: 400 }}>vs launch<Info text="Alive at 24 h if alive at X, divided by alive at 24 h from launch. Every token alive at 24 h was alive at X, so this equals 1 ÷ the share alive at X: it follows from the curve and is not a separate finding." /></th></tr></thead>
          <tbody>{k.conditional24h.map((c) => (<tr key={c.x} style={{ cursor: "default" }}><td>{c.x} h</td><td style={{ textAlign: "left" }}><b>{pct(c.p24GivenX)}</b></td><td>{c.atRiskAtX}</td><td style={{ color: "var(--dim)" }}>{Number.isFinite(c.times) ? `${c.times.toFixed(1)}×` : "–"}</td></tr>))}</tbody>
        </table>
      </section>
      <footer className="kpi-sub">Survival is measured on our daily random sample of new pools; definitions and limits on the Method page. Data by CoinGecko API.</footer>
    </div>
  );
}
