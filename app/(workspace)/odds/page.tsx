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
/* Every row (All launches weighted, each launchpad alone): lotteryText decides, so below minHitsForPoint tokens no
 * "1 in N" is shown. Table cells use the short "k of n measured". */
const cell = (r: Reach, short = false) => lotteryText(r, short);

/* Traits (3 December 2026): no "× gap" ratios. A band needs FEW_BAND tokens before any conclusion; a trait where one
 * band holds almost every token (ONE_BAND_SHARE of those with the trait read, the rest fewer than FEW_BAND together)
 * cannot separate survivors and is shown as one sentence instead of a comparison. */
const FEW_BAND = 30, ONE_BAND_SHARE = 0.9;
const PHRASE: Record<string, Record<string, string>> = {
  top10: { "Under 30%": "its top 10 holders below 30%", "30–60%": "its top 10 holders at 30–60%", "Over 60%": "its top 10 holders above 60%" },
  dev: { "0%": "a developer wallet holding 0%", "0–5%": "a developer wallet holding up to 5%", "Over 5%": "a developer wallet holding over 5%" },
  gt: { "Under 40": "a GT Score under 40", "40–70": "a GT Score of 40–70", "70 or higher": "a GT Score of 70 or higher" },
};
const oneBand = (tr: Traits["traits"][number]) => {
  const known = tr.bands.reduce((s, b) => s + b.n, 0);
  const top = tr.bands.reduce((a, b) => (b.n > a.n ? b : a));
  return known && top.n / known >= ONE_BAND_SHARE && known - top.n < FEW_BAND ? top : null;
};
function TraitGrid({ t, who }: { t: Traits; who: string }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 18 }}>
      {t.traits.map((tr) => {
        const only = oneBand(tr);
        return (
          <div key={tr.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <b style={{ fontSize: 13.5 }}>{tr.label}{tr.id === "top10" && <Info text="The top 10 includes the launch curve or pool itself, which holds most of the supply while a token is on its curve. “Over 60%” therefore mostly means “still on the curve”." />}</b>
            {only ? (
              <span className="section-note" style={{ margin: 0, fontSize: 13 }}>{`At launch almost every ${who} token has ${PHRASE[tr.id]?.[only.label] ?? `${tr.label.toLowerCase()} ${only.label}`}, so this trait cannot separate survivors (n=${n(only.n)}).`}</span>
            ) : tr.bands.map((b) => (
              <div key={b.label} style={{ display: "grid", gridTemplateColumns: "1fr 150px 92px", gap: 8, fontSize: 13, alignItems: "center", opacity: b.n >= FEW_BAND ? 1 : 0.55 }}>
                <span>{b.label}</span>
                <span>{b.n ? <><b>{b.pct.toFixed(1)}%</b> <span className="mono" style={{ fontSize: 10.5, color: "var(--dim)" }}>{t.weighted ? `${b.low.toFixed(0)}–${b.high.toFixed(0)}%` : `${b.k} of ${b.n}`}</span></> : "–"}</span>
                <span className="mono" style={{ fontSize: 11, color: "var(--dim)", textAlign: "right" }}>n={b.n}{b.n && b.n < FEW_BAND ? " · no conclusion" : ""}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** The one trait sentence worth reading: GT Score, the two bands with most tokens, as counts (pump.fun is unweighted). */
function gtInsight(t: Traits, def: string) {
  const gt = t.traits.find((x) => x.id === "gt");
  const [a, b] = (gt?.bands ?? []).filter((x) => x.n > 0).sort((x, y) => y.pct - x.pct);
  if (!a || !b || !a.k) return null;
  const small = Math.min(a.n, b.n) < FEW_BAND || a.k + b.k < 10;
  return `GT Score at launch is the trait that goes with survival here: ${a.k} of ${a.n} pump.fun tokens with ${PHRASE.gt[a.label] ?? a.label} were ever alive (${def}), against ${b.k} of ${b.n} with ${PHRASE.gt[b.label] ?? b.label}.${small ? ` Small numbers (${a.k + b.k} survivors${Math.min(a.n, b.n) < FEW_BAND ? `, ${Math.min(a.n, b.n)} tokens in one band` : ""}): read it as a hint, not a measured difference.` : ""} A correlation, not a cause.`;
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
  const gt = gtInsight(d.traits, def);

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
            {all.reached.map((r) => { const c = cell(r); return (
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
                  {l.reached.map((r) => { const c = cell(r, true); return (<td key={r.multiple} style={{ textAlign: "center", background: shade(r) }}><div style={{ fontWeight: 600 }}>{c.main}</div><div className="mono" style={{ fontSize: 10.5, color: "var(--text2)" }}>{c.sub}</div></td>); })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <span className="kpi-sub">Peak = the highest price that held for two consecutive traded minutes (a one-minute spike when a pool is drained does not count). “None of n” means no token in the sample got there; the true odds are at best the number shown. With fewer than {LOTTERY_RULE.minHitsForPoint} tokens at a level, a row shows “k of n measured” and “rarer than about 1 in X” (the end of the 95% interval), not a “1 in N” that one token would decide. Single-launchpad rows are unweighted. PumpSwap pools are tokens that already graduated, priced from their new pool: not launches, so not part of “All launches”. Fewer than 30 measured: read with care.</span>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="section-head"><h2 className="section-title">What goes with survival</h2><span className="kicker">Launch traits · pump.fun · daily sample n={n(d.traits.eligible)} · ever alive · {def}</span></div>
        <p className="section-note" style={{ margin: 0 }}>Traits read from CoinGecko Token Info at launch, shown for pump.fun alone: one launchpad, so the holders and curve work the same way for every token. Average: {d.traits.overall.pct.toFixed(1)}% of these tokens were ever alive ({d.traits.overall.k} of {n(d.traits.overall.n)}). Traits correlate with survival, they do not cause it.</p>
        {gt && <p className="section-note" style={{ margin: 0, borderLeft: "2px solid var(--acc)", paddingLeft: 10 }}>{gt}</p>}
        <TraitGrid t={d.traits} who="pump.fun" />
        {d.traitsLaunches && (
          <details>
            <summary className="kicker" style={{ cursor: "pointer" }}>All launchpads except PumpSwap · weighted by launches · n={n(d.traitsLaunches.eligible)} · average {d.traitsLaunches.overall.pct.toFixed(1)}%</summary>
            <div style={{ paddingTop: 10 }}><TraitGrid t={d.traitsLaunches} who="new" /></div>
            <span className="kpi-sub">Launchpads differ in these traits (and in how their curves hold supply), so this mix is harder to read than pump.fun alone.</span>
          </details>
        )}
        <span className="kpi-sub">Only the daily capture, where traits were read near birth (a later read would see survivors&apos; later state). Faded rows: fewer than {FEW_BAND} tokens, no conclusion drawn. A trait almost every token shares is described in one sentence, not compared.</span>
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
