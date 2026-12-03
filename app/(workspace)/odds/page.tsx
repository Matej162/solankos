import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DefinitionToggle } from "@/components/DefinitionToggle";
import { LaunchHour } from "@/components/OddsParts";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { defFrom } from "@/lib/server/overview";
import { launchpadName } from "@/lib/launchpads";
import { LOTTERY_RULE, lotteryText } from "@/lib/core/odds";

export const metadata: Metadata = { title: "Odds" };
export const revalidate = 600;

type Reach = { multiple: number; k: number; n: number; oneIn: number | null; oneInLow: number | null; oneInHigh: number | null };
type Lottery = { launchpads: string[]; weighted?: boolean; nEff?: number; pools: number; priced: number; noBaseline: number; measured: number; reached: Reach[] };
type Band = { label: string; k: number; n: number; pct: number; low: number; high: number };
type Traits = { launchpads?: string[]; weighted?: boolean; eligible: number; overall: Band; traits: Array<{ id: string; label: string; bands: Band[] }> };
type Odds = {
  lottery: Lottery[];
  traits: Traits; traitsLaunches?: Traits;
  launchHour: Array<{ launchpads: string[]; pools: number; hours: Array<{ hour: number; n: number; k: number }>; byHour: { pValue: number; minExpected: number } }>;
};

const n = (v: number) => Math.round(v).toLocaleString("en-US");
/* Weighted (All launches): lotteryText decides (no point estimate below minHitsForPoint tokens). One launchpad,
 * unweighted: "1 in N" from any count, as before. */
const cell = (r: Reach, weighted = false) => (weighted ? lotteryText(r) : r.n === 0 ? { kind: "empty", main: "–", sub: "no data" } : r.k ? { kind: "point", main: `1 in ${n(r.oneIn!)}`, sub: `${n(r.oneInLow!)}–${r.oneInHigh ? n(r.oneInHigh) : "∞"}` } : { kind: "none", main: `none of ${n(r.n)}`, sub: r.oneInLow ? `at best 1 in ${n(r.oneInLow)}` : "" });
function TraitGrid({ t }: { t: Traits }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 18 }}>
      {t.traits.map((tr) => {
        const usable = tr.bands.filter((b) => b.n >= 30);
        const best = usable.length > 1 ? usable.reduce((a, b) => (b.pct > a.pct ? b : a)) : null;
        const worst = usable.length > 1 ? usable.reduce((a, b) => (b.pct < a.pct ? b : a)) : null;
        return (
          <div key={tr.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <b style={{ fontSize: 13.5 }}>{tr.label}{tr.id === "top10" && <Info text="The top 10 includes the launch curve or pool itself, which holds most of the supply while a token is on its curve. “Over 60%” therefore mostly means “still on the curve”." />}</b>
              {best && worst && worst.pct > 0 && <span className="kicker">{(best.pct / worst.pct).toFixed(1)}× gap</span>}
            </div>
            {tr.bands.map((b) => (
              <div key={b.label} style={{ display: "grid", gridTemplateColumns: "1fr 110px 60px", gap: 8, fontSize: 13, alignItems: "center", opacity: b.n >= 30 ? 1 : 0.55 }}>
                <span>{b.label}</span>
                <span>{b.n ? <><b>{b.pct.toFixed(1)}%</b> <span className="mono" style={{ fontSize: 10.5, color: "var(--dim)" }}>{b.low.toFixed(0)}–{b.high.toFixed(0)}</span></> : "–"}</span>
                <span className="mono" style={{ fontSize: 11, color: "var(--dim)", textAlign: "right" }}>n={b.n}{b.n < 30 ? " · few" : ""}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const shade = (r: Reach) => (r.k && r.n ? `color-mix(in oklch, var(--spark) ${Math.round(14 + 50 * Math.min(1, Math.log10(1 + (r.k / r.n) * 100) / 2))}%, transparent)` : "var(--chip)");

export default async function OddsPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const d = await cached<Odds>(`odds:${def}`);
  if (!d) return <div className="content"><h1 className="page-title">Odds</h1><p className="section-note">No computed data yet.</p></div>;
  const all = d.lottery[0];
  /* launchpads first; PumpSwap (graduated pump.fun tokens) last, its own row, never part of "all" */
  const rows = d.lottery.filter((l) => l.launchpads.length === 1 && l.priced > 0 && l.launchpads[0] !== "pumpswap");
  const swap = d.lottery.find((l) => l.launchpads.length === 1 && l.launchpads[0] === "pumpswap" && l.priced > 0);
  const r10 = all.reached.find((r) => r.multiple === 10)!, r100 = all.reached.find((r) => r.multiple === 100)!;
  const pump = d.lottery.find((l) => l.launchpads[0] === "pump-fun" && l.launchpads.length === 1);

  return (
    <div className="content">
      <header className="page-head">
        <div>
          <h1 className="page-title">Odds</h1>
          <p className="page-sub">The real chance a new token pays off, and the launch traits that go with survival.</p>
        </div>
        <DefinitionToggle value={def} />
      </header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head">
          <h2 className="section-title">Lottery odds</h2>
          <span className="kicker">New launches, no PumpSwap · weighted by launches · measured n={n(all.measured)}{all.nEff ? `, effective n=${n(all.nEff)}` : ""} · 95% CI</span>
        </div>
        <div className="panel">
          <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            {all.reached.map((r) => { const c = cell(r, true); return (
              <div className="kpi" key={r.multiple}><span className="kicker">Chance of {r.multiple.toLocaleString("en-US")}×</span><span className="kpi-value" style={c.kind === "few" ? { fontSize: "1.15em" } : undefined}>{c.main}</span><span className="kpi-sub">{c.kind === "point" ? `${r.k} tokens · 95% CI ${c.sub}` : c.sub}</span></div>
            ); })}
          </div>
          <div className="kpi-sub" style={{ padding: "8px 16px" }}>
            Measured on {n(all.measured)} sampled new tokens (every launchpad except PumpSwap, weighted by launches) that still traded 5–15 minutes after launch; {n(all.noBaseline)} of {n(all.priced)} with prices had no trade in that window
            {pump ? ` (${n(pump.noBaseline)} of ${n(pump.priced)} on pump.fun)` : ""} and are left out. Each token counts for the launches indexed on its launchpad that day ÷ the tokens we sampled there. The 95% Wilson interval uses the effective sample size of the weights{all.nEff ? ` (${n(all.nEff)} of ${n(all.measured)})` : ""}, so it is wider than for an equal-weight sample. With fewer than {LOTTERY_RULE.minHitsForPoint} tokens at a level, no “1 in N” is shown (one token&apos;s weight would decide it), only the count and the end of the interval. Prices recorded from 2 Dec 2026.
          </div>
        </div>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Lottery ladder by launchpad</h2><span className="kicker">1 in N · 95% CI</span></div>
        <p className="section-note" style={{ margin: 0 }}>
          {r10.k >= LOTTERY_RULE.minHitsForPoint ? `Weighted by launches, 1 in ${n(r10.oneIn!)} new tokens reached 10× their price at minutes 5–15 (${r10.k} of ${n(r10.n)} measured)` : r10.k ? `${r10.k} of ${n(r10.n)} measured new tokens reached 10× their price at minutes 5–15: rarer than about 1 in ${n(r10.oneInLow!)}` : `None of ${n(r10.n)} measured new tokens reached 10× (at best 1 in ${n(r10.oneInLow!)})`}
          {r100.k >= LOTTERY_RULE.minHitsForPoint ? `; 1 in ${n(r100.oneIn!)} reached 100×.` : r100.k ? `; ${r100.k} reached 100× (rarer than about 1 in ${n(r100.oneInLow!)}).` : `; none reached 100× (at best 1 in ${n(r100.oneInLow!)}).`}
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Launchpad</th><th>Measured</th>{all.reached.map((r) => <th key={r.multiple}>{r.multiple.toLocaleString("en-US")}×</th>)}</tr></thead>
            <tbody>
              {[all, ...rows, ...(swap ? [swap] : [])].map((l) => (
                <tr key={l.launchpads.join()} style={{ cursor: "default", borderTop: l === swap ? "2px solid var(--line)" : undefined }}>
                  <td><b>{l.launchpads.length > 1 ? "All launches (weighted)" : l.launchpads[0] === "pumpswap" ? "PumpSwap · after graduation" : launchpadName(l.launchpads[0])}</b>{l === swap && <div className="kpi-sub">graduated pump.fun tokens, not in “All”</div>}</td>
                  <td style={{ textAlign: "left" }}>{n(l.measured)} <span style={{ color: "var(--dim)", fontSize: 11 }}>of {n(l.priced)}</span></td>
                  {l.reached.map((r) => { const c = cell(r, l === all); return (<td key={r.multiple} style={{ textAlign: "center", background: shade(r) }}><div style={{ fontWeight: 600 }}>{c.main}</div><div className="mono" style={{ fontSize: 10.5, color: "var(--text2)" }}>{c.sub}</div></td>); })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <span className="kpi-sub">Peak = the highest price that held for two consecutive traded minutes (a one-minute spike when a pool is drained does not count). “None of n” means no token in the sample got there; the true odds are at best the number shown. Single-launchpad rows are unweighted. PumpSwap pools are tokens that already graduated, priced from their new pool: not launches, so not part of “All launches”. Fewer than 30 measured: read with care.</span>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="section-head"><h2 className="section-title">What goes with survival</h2><span className="kicker">Launch traits · pump.fun · daily sample n={n(d.traits.eligible)} · ever alive · {def}</span></div>
        <p className="section-note" style={{ margin: 0 }}>Traits read from CoinGecko Token Info at launch, shown for pump.fun alone: one launchpad, so the holders and curve work the same way for every token. Average: {d.traits.overall.pct.toFixed(1)}% of these tokens were ever alive. Traits correlate with survival, they do not cause it.</p>
        <TraitGrid t={d.traits} />
        {d.traitsLaunches && (
          <details>
            <summary className="kicker" style={{ cursor: "pointer" }}>All launchpads except PumpSwap · weighted by launches · n={n(d.traitsLaunches.eligible)} · average {d.traitsLaunches.overall.pct.toFixed(1)}%</summary>
            <div style={{ paddingTop: 10 }}><TraitGrid t={d.traitsLaunches} /></div>
            <span className="kpi-sub">Launchpads differ in these traits (and in how their curves hold supply), so this mix is harder to read than pump.fun alone.</span>
          </details>
        )}
        <span className="kpi-sub">Only the daily capture, where traits were read near birth (a later read would see survivors&apos; later state). Faded rows: fewer than 30 tokens, no conclusion drawn.</span>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="section-head"><h2 className="section-title">Launch hour</h2><span className="kicker">UTC · pump.fun · ever alive · {def}</span></div>
        <LaunchHour data={d.launchHour.filter((h) => h.launchpads.length === 1)} def={def} />
        <span className="kpi-sub">pump.fun alone: a mix of launchpads launches differently by hour, so a pooled chart would show the mix, not the hour.</span>
      </section>
      <footer className="kpi-sub">Odds come from our daily random sample of new pools and CoinGecko minute prices; see Method. Data by CoinGecko API.</footer>
    </div>
  );
}
