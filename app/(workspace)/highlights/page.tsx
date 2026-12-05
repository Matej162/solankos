import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { GainersLosers } from "@/components/Movers";
import { TokenLogo } from "@/components/TokenLogo";
import { cached } from "@/lib/server/db";
import { topVolumePools, trendingPools, type PoolRow } from "@/lib/server/market";
import { asOf, defFrom, memeMovers } from "@/lib/server/overview";
import { launchpadName } from "@/lib/launchpads";
import { BEST_RULE_TEXT, TOO_FEW_LAUNCHPADS } from "@/lib/core/best";

export const metadata: Metadata = { title: "Highlights" };
export const revalidate = 300;

type Pick = { address: string | null; symbol: string; launchpad: string; createdAt: string; hours: number; alive: boolean; image?: string | null };
type Highlights = {
  cohortSize: number; windowEnd: string | null; sampled: number; stillAlive: number; deathsInCohort: number; floorMinutes?: number; deathsAtFloor?: number;
  longest: Pick | null; fastestDeath: Pick | null; launchpadOfDayWhy?: string; launchpadOfDay: { launchpad: string; n: number; k: number; pct: number; low: number; high: number } | null;
};
const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const usd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${v.toFixed(0)}`);
const age = (h: number | null) => (h === null ? "–" : h < 48 ? `${h.toFixed(0)} h` : `${(h / 24).toFixed(0)} d`);

function PoolTable({ title, rows }: { title: string; rows: PoolRow[] }) {
  return (
    <div className="panel" style={{ overflowX: "auto" }}>
      <div style={{ padding: "12px 14px 0" }}><b>{title}</b></div>
      <table className="table" style={{ fontSize: 13 }}>
        <thead><tr><th>#</th><th>Pool</th><th>DEX</th><th>24h volume</th><th>24h</th><th>Age</th></tr></thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.address} style={{ cursor: p.baseAddress ? "pointer" : "default" }}>
              <td style={{ color: "var(--dim)" }}>{i + 1}</td>
              <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><TokenLogo src={p.image} symbol={p.name} size={20} />{p.baseAddress ? <Link href={`/token?address=${p.baseAddress}`}><b>{p.name}</b></Link> : <b>{p.name}</b>}{p.stock && <span className="badge badge-acc" style={{ marginLeft: 8 }}>xStock</span>}</span></td>
              <td style={{ textAlign: "left" }}>{p.dex}</td>
              <td>{usd(p.volume24)}</td>
              <td className={p.change24 === null ? "" : p.change24 >= 0 ? "up" : "down"}>{p.change24 === null ? "–" : `${p.change24 >= 0 ? "+" : ""}${p.change24.toFixed(1)}%`}</td>
              <td style={{ color: "var(--dim)" }}>{age(p.ageHours)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function HighlightsPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [h, movers, trending, volume] = await Promise.all([cached<Highlights>(`highlights:${def}`), memeMovers(), trendingPools(), topVolumePools()]);
  const top10 = volume.slice(0, 10);
  const stocks = top10.filter((p) => p.stock).length;
  /* What the top 10 by volume are: their combined volume and the DEX that runs most of them (from the live list) */
  const top10Volume = top10.reduce((s, p) => s + p.volume24, 0);
  const dexCount = [...top10.reduce((m, p) => m.set(p.dex, (m.get(p.dex) ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])[0];
  const trendAges = trending.map((p) => p.ageHours).filter((x): x is number => x !== null).map((h) => h / 24).sort((a, b) => a - b);
  const medianAge = trendAges.length ? trendAges[Math.floor(trendAges.length / 2)] : null;

  return (
    <div className="content">
      <header className="page-head">
        <div><h1 className="page-title">Highlights</h1><p className="page-sub">Today&apos;s movers, pools and survival stories on Solana.</p></div>
        <DefinitionBadge value={def} />
      </header>

      {h && (
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="section-head"><h2 className="section-title">Pulse highlights</h2><span className="kicker">From our sample · {def} · new launches (no PumpSwap) · latest daily sample n={h.cohortSize.toLocaleString("en-US")}</span></div>
          <div className="panel split">
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="kicker">Longest-living sampled token</span>
              {h.longest ? (<>
                <span style={{ fontSize: 22, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 10 }}><TokenLogo src={h.longest.image} symbol={h.longest.symbol} size={28} />{h.longest.address ? <Link href={`/token?address=${h.longest.address}`}>${h.longest.symbol}</Link> : `$${h.longest.symbol}`} <span style={{ fontSize: 14, fontWeight: 500, color: "var(--up)" }}>{hrs(h.longest.hours)} alive</span></span>
                <span className="section-note">{launchpadName(h.longest.launchpad)} launch, still meeting the {def} rule; {h.stillAlive} of {h.sampled.toLocaleString("en-US")} sampled tokens are alive now.</span>
              </>) : <span className="section-note">No sampled token is alive now.</span>}
            </div>
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="kicker">Launchpad of the day</span>
              {h.launchpadOfDay ? (<>
                <span style={{ fontSize: 22, fontWeight: 700 }}>{launchpadName(h.launchpadOfDay.launchpad)} <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text2)" }}>{h.launchpadOfDay.pct.toFixed(1)}% at 1 h</span></span>
                <span className="section-note">{`Best 1 h survival in the latest daily sample (${h.launchpadOfDay.k} of ${h.launchpadOfDay.n}, 95% CI ${h.launchpadOfDay.low.toFixed(0)}–${h.launchpadOfDay.high.toFixed(0)}%); ranked: launchpads with ${BEST_RULE_TEXT}.`}</span>
              </>) : <span className="section-note">{h.launchpadOfDayWhy === "fewLaunchpads" ? `Too few launchpads with enough tokens to compare yet: a launchpad of the day needs at least two that pass the rule (${BEST_RULE_TEXT}).` : `Too few tokens in the latest daily sample to name a launchpad (${BEST_RULE_TEXT}).`}</span>}
            </div>
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="kicker">Fastest death of the day</span>
              {h.fastestDeath ? (<>
                <span style={{ fontSize: 22, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 10 }}><TokenLogo src={h.fastestDeath.image} symbol={h.fastestDeath.symbol} size={28} />{h.fastestDeath.address ? <Link href={`/token?address=${h.fastestDeath.address}`}>${h.fastestDeath.symbol}</Link> : `$${h.fastestDeath.symbol}`} <span style={{ fontSize: 14, fontWeight: 500, color: "var(--down)" }}>{hrs(h.fastestDeath.hours)}</span></span>
                <span className="section-note">{launchpadName(h.fastestDeath.launchpad)} launch: had a real market, then its last real trade came {hrs(h.fastestDeath.hours)} after launch ({h.deathsInCohort} such deaths in the latest sample).</span>
                {h.floorMinutes !== undefined && h.fastestDeath.hours * 60 < h.floorMinutes + 5 && (
                  <span className="section-note"><span className="badge" style={{ marginRight: 6 }}>measurement floor</span>The {def} rule needs {h.floorMinutes} traded minutes, so no death before about {h.floorMinutes} min can be seen; faster ones count as never alive. {h.deathsAtFloor} of {h.deathsInCohort} deaths came within {h.floorMinutes + 5} min.</span>
                )}
              </>) : <span className="section-note">No death among tokens that had a market in the latest sample.</span>}
            </div>
          </div>
        </section>
      )}

      <GainersLosers movers={movers} asOf={asOf(movers)} />

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Pools</h2><span className="kicker">Solana DEXes · 24h · live</span></div>
        <p className="section-note" style={{ margin: 0 }}>
          {top10.length ? `The ${top10.length} highest-volume Solana pools traded ${usd(top10Volume)} in 24 h${dexCount ? `; ${dexCount[1]} of them are on ${dexCount[0]}` : ""}${stocks ? `, ${stocks} trade a tokenized stock (xStock)` : ""}. ` : ""}
          {medianAge !== null ? `Half of today's ${trending.length} trending pools are under ${medianAge < 2 ? `${(medianAge * 24).toFixed(0)} hours` : `${medianAge.toFixed(0)} days`} old.` : ""}
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(460px, 1fr))", gap: 16 }}>
          <PoolTable title="Trending pools" rows={trending.slice(0, 10)} />
          <PoolTable title="Highest-volume pools" rows={top10} />
        </div>
        <span className="kpi-sub">A pool is marked xStock only when CoinGecko names its base token an xStock. Data by CoinGecko API.</span>
      </section>
    </div>
  );
}
