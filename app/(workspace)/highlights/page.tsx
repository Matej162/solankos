import { LaunchpadLabel } from "@/components/LaunchpadMark";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { DefinitionBadge } from "@/components/DefinitionBadge";
import { AthDistance, GainersLosers, HighestVolume } from "@/components/Movers";
import { LaunchBars, type LaunchDay } from "@/components/EtfParts";
import { Faq } from "@/components/Faq";
import { Info } from "@/components/Tooltip";
import { TokenLogo } from "@/components/TokenLogo";
import { cached } from "@/lib/server/db";
import { topVolumePools, trendingPools, type PoolRow } from "@/lib/server/market";
import { asOf, defFrom, memeMovers } from "@/lib/server/overview";
import { launchpadName } from "@/lib/launchpads";
import { BEST_RULE_TEXT } from "@/lib/core/best";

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

/** 24 h change of a pool: "new" when the pool is younger than 24 h (CoinGecko's 24 h change then starts mid-life). */
const change = (p: PoolRow) => (p.ageHours !== null && p.ageHours < 24 ? <span style={{ color: "var(--text2)" }}>new</span> : p.change24 === null ? "–" : `${p.change24 >= 0 ? "+" : ""}${p.change24.toFixed(1)}%`);

function PoolTable({ title, rows }: { title: string; rows: PoolRow[] }) {
  return (
    <div className="panel">
      <div style={{ padding: "12px 14px 0" }}><b>{title}</b></div>
      <table className="table pool-table" style={{ fontSize: 13 }}>
        <colgroup><col style={{ width: 36 }} /><col /><col style={{ width: 112 }} /><col style={{ width: 76 }} /><col style={{ width: 64 }} /><col className="pool-age" style={{ width: 58 }} /></colgroup>
        <thead><tr><th>#</th><th>Pool</th><th>DEX</th><th>Vol 24h</th><th>24h</th><th className="pool-age">Age</th></tr></thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.address} style={{ cursor: p.baseAddress ? "pointer" : "default" }}>
              <td style={{ color: "var(--dim)" }}>{i + 1}</td>
              <td className="pool-name"><span style={{ display: "inline-flex", alignItems: "center", gap: 8, maxWidth: "100%" }}><TokenLogo src={p.image} symbol={p.name} size={20} /><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{p.baseAddress ? <Link href={`/token?address=${p.baseAddress}`}><b>{p.name}</b></Link> : <b>{p.name}</b>}</span>{p.stock && <span className="badge badge-acc">xStock</span>}</span></td>
              <td className="pool-dex">{p.dex}</td>
              <td>{usd(p.volume24)}</td>
              <td className={p.ageHours !== null && p.ageHours < 24 ? "" : p.change24 === null ? "" : p.change24 >= 0 ? "up" : "down"}>{change(p)}</td>
              <td className="pool-age" style={{ color: "var(--dim)" }}>{age(p.ageHours)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function HighlightsPage() {
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const [h, movers, trending, volume, launches] = await Promise.all([cached<Highlights>(`highlights:${def}`), memeMovers(), trendingPools(), topVolumePools(), cached<{ windows: Array<{ window: string; launches: number; sampled: number; from?: string; to?: string }> }>("launches")]);
  /* Launches per UTC day (7 December 2026, Matej): a bar is dated by the middle of the window it covers (UTC) and is
   * normalised to 24 h (launches ÷ hours of the window × 24); windows whose middles fall on the same date are merged
   * (sum of launches ÷ sum of hours × 24). A late daily run (4 December's, delivered at 01:00 UTC on the 5th) so sits on
   * the day it mostly covers. A rebuilt window (backfill, undercounts older days) is used only on a date no other window
   * covers. A date without any window is an empty place on the axis. Without stored bounds: the window's day and 24 h. */
  const H = 3_600_000;
  const spans = (launches?.windows ?? []).map((w) => {
    const [kind, day] = w.window.split("|");
    const from = w.from ? Date.parse(w.from) : Date.parse(`${day}T00:00:00Z`), to = w.to ? Date.parse(w.to) : from + 24 * H;
    return { kind, launches: w.launches, from, to, hours: (to - from) / H, date: new Date((from + to) / 2).toISOString().slice(0, 10) };
  }).filter((w) => w.hours > 0);
  const byDate = new Map<string, typeof spans>();
  for (const w of spans.filter((x) => x.kind !== "backfill")) byDate.set(w.date, [...(byDate.get(w.date) ?? []), w]);
  for (const w of spans.filter((x) => x.kind === "backfill")) if (!byDate.has(w.date) || byDate.get(w.date)!.every((x) => x.kind === "backfill")) byDate.set(w.date, [...(byDate.get(w.date) ?? []), w]);
  const dates = [...byDate.keys()].sort();
  const launchDays: LaunchDay[] = [];
  for (let t = dates.length ? Date.parse(dates[0]) : 0; dates.length && t <= Date.parse(dates.at(-1)!); t += 24 * H) {
    const date = new Date(t).toISOString().slice(0, 10), ws = byDate.get(date);
    launchDays.push(ws
      ? { date, launches: Math.round((ws.reduce((s, w) => s + w.launches, 0) / ws.reduce((s, w) => s + w.hours, 0)) * 24), kind: ws.every((w) => w.kind === "backfill") ? "backfill" : "window", windows: ws.map((w) => ({ from: new Date(w.from).toISOString(), to: new Date(w.to).toISOString() })) }
      : { date, launches: null, kind: "none", windows: [] });
  }
  /* "about N a day": the mean of the daily captures' launches, as before (unchanged) */
  const daily = (launches?.windows ?? []).filter((w) => w.window.startsWith("daily|"));
  const dailyN = daily.length;
  const perDay = dailyN ? Math.round(daily.reduce((t, w) => t + w.launches, 0) / dailyN) : null;
  const top10 = volume.slice(0, 10);
  const stocks = top10.filter((p) => p.stock).length;
  /* What the top 10 by volume are: their combined volume and the DEX that runs most of them (from the live list) */
  const top10Volume = top10.reduce((s, p) => s + p.volume24, 0);
  const dexCount = [...top10.reduce((m, p) => m.set(p.dex, (m.get(p.dex) ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])[0];
  const trendAges = trending.map((p) => p.ageHours).filter((x): x is number => x !== null).map((h) => h / 24).sort((a, b) => a - b);
  const medianAge = trendAges.length ? trendAges[Math.floor(trendAges.length / 2)] : null;

  const faq = [
    { q: "What is the longest-living sampled token?", a: <p>{`The token from our daily random sample that has kept a real market the longest so far, counted from launch.${h ? ` ${h.stillAlive} of ${h.sampled.toLocaleString("en-US")} sampled new tokens are alive now under the ${def} definition.` : ""}`}</p> },
    { q: "How is the launchpad of the day chosen?", a: <p>{`The launchpad with the best share alive 1 h after launch in the latest daily sample, named only under the best-launchpad rule (${BEST_RULE_TEXT}) and only when at least two launchpads pass it.`}</p> },
    { q: "Why can the fastest death not be faster?", a: <p>{h ? `Trades are counted as traded minutes, so under the ${def} rule a token needs ${h.floorMinutes} traded minutes before it counts as alive, and no death before about ${h.floorMinutes} min can be seen; faster ones count as never alive. In the latest sample ${h.deathsAtFloor} of ${h.deathsInCohort} deaths came within ${(h.floorMinutes ?? 0) + 5} min.` : "Trades are counted as traded minutes, so a token needs a few traded minutes before it counts as alive."}</p> },
    { q: "Where does the data come from?", a: <p>Sampled tokens come from our daily random sample of new launches (CoinGecko on-chain pools and minute OHLCV; PumpSwap left out). Movers are the 150 most-traded coins in CoinGecko&apos;s “Solana Meme” category; pools are CoinGecko&apos;s trending and highest-volume Solana pools, live. A pool is marked xStock only when CoinGecko names its base token an xStock.</p> },
  ];
  return (
    <div className="content dz">
      <header className="page-head">
        <div><h1 className="page-title">Highlights</h1><p className="page-sub">Today&apos;s movers, pools and survival stories on Solana.</p></div>
        <DefinitionBadge value={def} />
      </header>

      {h && (
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="section-head"><h2 className="section-title">Pulse highlights</h2><Info text={`From our daily random sample of new launches (PumpSwap left out): the longest-living token, the launchpad with the best 1 h survival in the latest sample, and the fastest death in it. n=${h.cohortSize.toLocaleString("en-US")} in the latest daily sample, ${h.sampled.toLocaleString("en-US")} sampled in all, ${def} definition.`} /></div>
          <div className="panel split">
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="kicker">Longest-living sampled token</span>
              {h.longest ? (<>
                <span style={{ fontSize: 22, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 10 }}><TokenLogo src={h.longest.image} symbol={h.longest.symbol} size={28} />{h.longest.address ? <Link href={`/token?address=${h.longest.address}`}>${h.longest.symbol}</Link> : `$${h.longest.symbol}`} <span style={{ fontSize: 14, fontWeight: 500, color: "var(--up)" }}>{hrs(h.longest.hours)} alive</span></span>
                <span className="section-note">{launchpadName(h.longest.launchpad)} launch, still meeting the {def} rule.</span>
              </>) : <span className="section-note">No sampled token is alive now.</span>}
            </div>
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="kicker">Launchpad of the day</span>
              {h.launchpadOfDay ? (<>
                <span style={{ fontSize: 22, fontWeight: 700 }}><LaunchpadLabel id={h.launchpadOfDay.launchpad} size={20} /> <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text2)" }}>{h.launchpadOfDay.pct.toFixed(1)}% at 1 h</span></span>
                <span className="section-note">{`Best 1 h survival in the latest daily sample (${h.launchpadOfDay.k} of ${h.launchpadOfDay.n}, 95% CI ${h.launchpadOfDay.low.toFixed(0)}–${h.launchpadOfDay.high.toFixed(0)}%).`}</span>
              </>) : <span className="section-note">{h.launchpadOfDayWhy === "fewLaunchpads" ? "Too few launchpads with enough tokens to compare yet." : "Too few tokens in the latest daily sample to name a launchpad."}</span>}
            </div>
            <div className="panel-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="kicker">Fastest death of the day<Info text={`Measurement floor: a token needs ${h.floorMinutes} traded minutes to count as alive, so no death before about ${h.floorMinutes} min can be seen.`} /></span>
              {h.fastestDeath ? (<>
                <span style={{ fontSize: 22, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 10 }}><TokenLogo src={h.fastestDeath.image} symbol={h.fastestDeath.symbol} size={28} />{h.fastestDeath.address ? <Link href={`/token?address=${h.fastestDeath.address}`}>${h.fastestDeath.symbol}</Link> : `$${h.fastestDeath.symbol}`} <span style={{ fontSize: 14, fontWeight: 500, color: "var(--down)" }}>{hrs(h.fastestDeath.hours)}</span></span>
                <span className="section-note">{launchpadName(h.fastestDeath.launchpad)} launch: its last real trade came {hrs(h.fastestDeath.hours)} after launch.</span>
              </>) : <span className="section-note">No death among tokens that had a market in the latest sample.</span>}
            </div>
          </div>
        </section>
      )}

      <GainersLosers movers={movers} asOf={asOf(movers)} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(460px, 1fr))", gap: 16 }}>
        <HighestVolume movers={movers} />
        <AthDistance movers={movers} />
      </div>

      <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="section-head"><h2 className="section-title">Pools</h2><Info text="CoinGecko’s trending and highest-volume Solana pools on Solana DEXes, 24 h, live. Pools of two stablecoins (USDT / USDC) are left out; a pool younger than 24 h shows new instead of a 24 h change." /></div>
        <p className="section-note" style={{ margin: 0 }}>
          {top10.length ? `The ${top10.length} highest-volume Solana pools traded ${usd(top10Volume)} in 24 h${dexCount ? `; ${dexCount[1]} of them are on ${dexCount[0]}` : ""}${stocks ? `, ${stocks} trade a tokenized stock (xStock)` : ""}. ` : ""}
          {medianAge !== null ? `Half of today's ${trending.length} trending pools are under ${medianAge < 2 ? `${(medianAge * 24).toFixed(0)} hours` : `${medianAge.toFixed(0)} days`} old.` : ""}
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(460px, 1fr))", gap: 16 }}>
          <PoolTable title="Trending pools" rows={trending.slice(0, 10)} />
          <PoolTable title="Highest-volume pools" rows={top10} />
        </div>
      </section>
      {launchDays.length > 0 && (
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <LaunchBars days={launchDays} head={<><h2 className="section-title">Daily memecoin launches</h2><Info text="Launches indexed by CoinGecko per day (pages × 20), launchpads only (PumpSwap left out); a bar is dated by the middle of the window it covers (UTC) and normalised to 24 h; two windows on one date are merged. Faded: rebuilt later, undercounts older days. A day no window covers stays empty." /><span className="mono">{`n=${dailyN} daily captures`}</span></>} />
          <p className="section-note" style={{ margin: 0 }}>{`Launches never take a weekend off: about ${perDay !== null ? perDay.toLocaleString("en-US") : "–"} a day indexed.`}</p>
        </section>
      )}
      <Faq title="About Highlights" items={faq} />
    </div>
  );
}
