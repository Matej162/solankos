import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { LaunchHour } from "@/components/OddsParts";
import { Faq } from "@/components/Faq";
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
  if (!d) return <div className="content dz"><h1 className="page-title">Odds</h1><p className="section-note">No computed data yet.</p></div>;
  const all = d.lottery[0];
  /* launchpads first; PumpSwap (graduated pump.fun tokens) last, its own row, never part of "all" */
  const rows = d.lottery.filter((l) => l.launchpads.length === 1 && l.priced > 0 && l.launchpads[0] !== "pumpswap");
  const swap = d.lottery.find((l) => l.launchpads.length === 1 && l.launchpads[0] === "pumpswap" && l.priced > 0);
  const r10 = all.reached.find((r) => r.multiple === 10)!, r100 = all.reached.find((r) => r.multiple === 100)!;
  const pump = d.lottery.find((l) => l.launchpads[0] === "pump-fun" && l.launchpads.length === 1);
  const gt = gtInsight(d.traits, def);
  /* explanations live in the questions at the foot (5 December 2026); every number in them comes from the cache */
  const faq = [
    { q: "How are the odds measured?", a: <p>{`For every sampled new token we take its price in minutes 5–15 after launch (volume-weighted) and the highest price that later held for two consecutive traded minutes. "1 in N reached 10×" means one in N tokens got to ten times that minute 5–15 price. ${n(all.measured)} tokens still traded in that window; ${n(all.noBaseline)} of ${n(all.priced)} with prices did not and are left out${pump ? ` (${n(pump.noBaseline)} of ${n(pump.priced)} on pump.fun)` : ""}. Prices are recorded from 2 Dec 2026.`}</p> },
    { q: "Why is there sometimes no “1 in N”?", a: <p>{`With fewer than ${LOTTERY_RULE.minHitsForPoint} tokens at a level, one token would decide the number. Then we show the count ("k of n measured") and the best case the data allow ("at best about 1 in X", the end of the 95% interval). "None of n" means no sampled token got there.`}</p> },
    { q: "Why are the intervals so wide?", a: <p>{`"All launches" is weighted by how many tokens each launchpad launches, so pump.fun counts as much as it launches. Weighting makes the sample act smaller: ${n(all.measured)} tokens act like ${all.nEff ? n(all.nEff) : "fewer"}, which widens the 95% Wilson interval. Single-launchpad rows are not weighted.`}</p> },
    { q: "What counts as the peak?", a: <p>{`The highest price that held for two consecutive traded minutes, the first with at least ${LOTTERY_RULE.minMinuteUsd} of volume. A one-minute spike when a pool is drained is not a price anyone could sell at, so it does not count.`}</p> },
    { q: "Why is PumpSwap a separate row?", a: <p>PumpSwap pools hold pump.fun tokens that already graduated, priced from their new pool. They are not launches, so they are not part of “All launches”.</p> },
    { q: "Do launch traits predict survival?", a: <p>{`No. Traits read from CoinGecko Token Info near launch go with survival, they do not cause it. pump.fun is shown alone (${n(d.traits.eligible)} tokens from the daily capture, ${d.traits.overall.pct.toFixed(1)}% ever alive on average) because a mix of launchpads differs in how curves hold supply. Bands with fewer than ${FEW_BAND} tokens are faded and draw no conclusion; a trait almost every token shares is described in one sentence.`}</p> },
    { q: "Why is the launch hour shown for pump.fun only?", a: <p>Launchpads launch at different hours, so a pooled chart would show the mix of launchpads, not the effect of the hour.</p> },
    { q: "Where does the data come from?", a: <p>Prices are the CoinGecko on-chain minute candles of each sampled token. The all-launches row covers new launches only (PumpSwap left out) and is weighted by launches; single-launchpad rows are plain counts. Launch traits come from CoinGecko Token Info.</p> },
  ];

  return (
    <div className="content dz">
      <header className="page-head">
        <div>
          <h1 className="page-title">Odds</h1>
          <p className="page-sub">The real chance a new token pays off, and the launch traits that go with survival.</p>
        </div>
        <DefinitionBadge value={def} />
      </header>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head">
          <h2 className="section-title">Lottery odds</h2><Info text="The chance that a new token reached 2×, 10×, 100× or 1,000× its price in minutes 5–15 after launch, weighted by launches; from 5 tokens a level shows “1 in N”, fewer show the count and the best case." />
        </div>
        <div className="panel">
          <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            {all.reached.map((r) => { const c = cell(r); return (
              <div className="kpi" key={r.multiple}><span className="kicker">Chance of {r.multiple.toLocaleString("en-US")}×</span><span className="kpi-value" style={c.kind === "few" ? { fontSize: "1.15em" } : undefined}>{c.main}</span><span className="kpi-sub">{c.kind === "point" ? `${r.k} tokens · 95% CI ${c.sub}` : c.sub}</span></div>
            ); })}
          </div>
          <div className="src" style={{ padding: "8px 16px" }}>n={n(all.measured)} measured{all.nEff ? ` (effective ${n(all.nEff)})` : ""} · 95% CI</div>
        </div>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Lottery ladder by launchpad</h2><Info text="Each cell: 1 in N tokens reached that multiple, with the 95% interval under it; “k of n measured” and “at best about 1 in X” when fewer than 5 tokens got there. Single-launchpad rows are unweighted." /></div>
        <p className="section-note" style={{ margin: 0 }}>
          {r10.k >= LOTTERY_RULE.minHitsForPoint ? `Weighted by launches, 1 in ${n(r10.oneIn!)} new tokens reached 10× their price at minutes 5–15 (${r10.k} of ${n(r10.n)} measured)` : r10.k ? `${r10.k} of ${n(r10.n)} measured new tokens reached 10× their price at minutes 5–15: at best about 1 in ${n(r10.oneInLow!)}` : `None of ${n(r10.n)} measured new tokens reached 10× (at best 1 in ${n(r10.oneInLow!)})`}
          {r100.k >= LOTTERY_RULE.minHitsForPoint ? `; 1 in ${n(r100.oneIn!)} reached 100×.` : r100.k ? `; ${r100.k} reached 100× (at best about 1 in ${n(r100.oneInLow!)}).` : `; none reached 100× (at best 1 in ${n(r100.oneInLow!)}).`}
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
        <span className="src">n per row as shown · single-launchpad rows unweighted</span>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="section-head"><h2 className="section-title">What goes with survival</h2><Info text="Launch traits read from CoinGecko Token Info near launch, against the share ever alive. A correlation, not a cause; faded rows have fewer than 30 tokens." /></div>
        <p className="section-note" style={{ margin: 0 }}>{gt ?? `On average ${d.traits.overall.pct.toFixed(1)}% of these pump.fun tokens were ever alive (${d.traits.overall.k} of ${n(d.traits.overall.n)}).`}</p>
        <TraitGrid t={d.traits} who="pump.fun" />
        {d.traitsLaunches && (
          <details>
            <summary className="kicker" style={{ cursor: "pointer" }}>All launchpads except PumpSwap · weighted by launches · n={n(d.traitsLaunches.eligible)} · average {d.traitsLaunches.overall.pct.toFixed(1)}%</summary>
            <div style={{ paddingTop: 10 }}><TraitGrid t={d.traitsLaunches} who="new" /></div>
          </details>
        )}
        <span className="src">n={n(d.traits.eligible)} pump.fun tokens · daily capture · ever alive · {def}</span>
      </section>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="section-head"><h2 className="section-title">Launch hour</h2><Info text="Share of pump.fun tokens ever alive by the UTC hour they launched, with a test of whether the hour matters at all." /></div>
        <LaunchHour data={d.launchHour.filter((h) => h.launchpads.length === 1)} def={def} />
        <span className="src">pump.fun · UTC · ever alive · {def}</span>
      </section>
      <Faq title="About Odds" items={faq} />
      <footer className="src">Data by CoinGecko API · daily random sample of new launches · see Method.</footer>
    </div>
  );
}
