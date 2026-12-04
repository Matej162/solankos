import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { CheckToken } from "@/components/CheckToken";
import { CopyButton } from "@/components/CopyButton";
import { DefinitionToggle } from "@/components/DefinitionToggle";
import { SurvivalChart } from "@/components/SurvivalChart";
import { Info } from "@/components/Tooltip";
import { cached, query } from "@/lib/server/db";
import { defFrom } from "@/lib/server/overview";
import { allowReport, mintFromCoin, tokenReport } from "@/lib/server/token";
import { launchpadName } from "@/lib/launchpads";

export const metadata: Metadata = { title: "Token report" };
export const dynamic = "force-dynamic";

const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(3)}`);

type Band = { label: string; k: number; n: number; pct: number };
type TraitSet = { traits: Array<{ id: string; label: string; bands: Band[] }> };
type Traits = { traits: TraitSet; traitsLaunches?: TraitSet };

/** Which band of a trait a value falls in (same cut points as the Odds page). */
function bandOf(id: string, v: number | null): string | null {
  if (v === null) return null;
  if (id === "top10") return v < 30 ? "Under 30%" : v <= 60 ? "30–60%" : "Over 60%";
  if (id === "dev") return v === 0 ? "0%" : v <= 5 ? "0–5%" : "Over 5%";
  if (id === "gt") return v < 40 ? "Under 40" : v < 70 ? "40–70" : "70 or higher";
  return null;
}

async function Search({ message }: { message?: string }) {
  /* Real tokens from today's sample, as starting points: new launches only (no PumpSwap), each token and each name once */
  const rows = await query<{ token_address: string; name: string; launchpad: string }>(
    "SELECT token_address, name, launchpad FROM pools WHERE capture_kind = 'daily' AND launchpad != 'pumpswap' ORDER BY created_at DESC LIMIT 60"
  ).catch(() => []);
  const seen = new Set<string>();
  const recent = rows.filter((r) => {
    const symbol = r.name.split(" / ")[0].trim().toUpperCase();
    if (seen.has(r.token_address) || seen.has(symbol)) return false;
    seen.add(r.token_address); seen.add(symbol);
    return true;
  }).slice(0, 8);
  return (
    <div className="content">
      <header className="page-head"><div><h1 className="page-title">Token report</h1><p className="page-sub">Paste any Solana token address: we measure it live by the same rules as the survival curves and place it on its launchpad&apos;s curve.</p></div></header>
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <CheckToken large />
        {message && <p className="err" role="alert" style={{ margin: 0 }}>{message}</p>}
        {recent.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <span className="kicker">From today&apos;s sample</span>
            {recent.map((r) => (<Link key={r.token_address} href={`/token?address=${r.token_address}`} className="btn" style={{ height: 28, fontSize: 12 }}>{r.name.split(" / ")[0]} <span style={{ color: "var(--dim)" }}>{launchpadName(r.launchpad)}</span></Link>))}
          </div>
        )}
      </section>
      <p className="kpi-sub">Each report costs a few CoinGecko calls and is cached for 5 minutes. Data by CoinGecko API.</p>
    </div>
  );
}

export default async function TokenPage({ searchParams }: { searchParams: Promise<{ address?: string; coin?: string }> }) {
  const sp = await searchParams;
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  let address = sp.address?.trim();
  if (!address && sp.coin) {
    address = (await mintFromCoin(sp.coin)) ?? undefined;
    if (!address) return <Search message="This coin has no Solana token address on CoinGecko." />;
  }
  if (!address) return <Search />;
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowReport(ip)) return <Search message="Too many reports from this address in 10 minutes. Try again shortly." />;
  const r = await tokenReport(address, def);
  if ("error" in r) return <Search message={r.error} />;

  const traits = await cached<Traits>(`odds:${def}`);
  const lp = r.launch.launchpadId ? launchpadName(r.launch.launchpadId) : null;
  const cohortName = lp ? (r.launch.launchpadId === "pumpswap" ? "PumpSwap pools (graduated pump.fun tokens)" : `${lp} tokens`) : "new tokens on all launchpads (weighted by launches)";
  /* Trait bands: pump.fun's own for a pump.fun token, else all launchpads except PumpSwap (weighted) */
  const traitSet = r.launch.launchpadId === "pump-fun" ? traits?.traits : traits?.traitsLaunches ?? traits?.traits;
  const s = r.status;
  const headline = !s.everAlive
    ? { big: "Never alive", text: `This token never had a real market by the ${def} definition, like ${r.cohort ? (100 - r.cohort.everAlivePct).toFixed(0) : "–"}% of sampled ${cohortName}.` }
    : s.alive
      ? (r.cohort?.atAge
        ? { big: pct(r.cohort.atAge.survival), text: `of ${cohortName} are still alive at ${hrs(r.launch.ageHours)}, this token's age. It is one of them.` }
        : { big: "Alive", text: `It still trades at ${hrs(r.launch.ageHours)}; too few sampled ${cohortName} are observed alive this long yet to compare.` })
      : { big: `Died at ${hrs(s.lifetimeHours)}`, text: `Its last real trade came ${hrs(s.lifetimeHours)} after launch${r.cohort?.atDeath ? `; ${pct(r.cohort.atDeath.survival)} of ${cohortName} were still alive at that age` : ""}.` };
  const share = `${r.symbol}: ${headline.big} ${headline.text} (${def} definition). Data by CoinGecko API, via Solana Pulse`;

  return (
    <div className="content">
      <header className="page-head">
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          {r.image ? (<img src={r.image} alt="" width={44} height={44} style={{ borderRadius: "50%" }} />) : <span className="brand-mark" style={{ width: 44, height: 44, flexBasis: 44 }} />}
          <div>
            <h1 className="page-title">${r.symbol} <span style={{ fontSize: 15, color: "var(--dim)", fontWeight: 400 }}>{r.name}</span></h1>
            <p className="page-sub mono" style={{ fontSize: 12 }}>{r.address}</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
          <a className="btn btn-sol" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(share)}`} target="_blank" rel="noopener">Share on X</a>
          <CopyButton text={r.address} />
          <DefinitionToggle value={def} />
        </div>
      </header>

      <div className="panel">
        <div className="grid-kpi" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
          <div className="kpi"><span className="kicker">Launch</span><span className="kpi-value" style={{ fontSize: 17 }}>{lp ?? r.launch.dex}</span><span className="kpi-sub">{new Date(r.launch.createdAt * 1000).toUTCString().slice(5, 22)} UTC{!lp ? " · not a sampled launchpad" : ""}</span></div>
          <div className="kpi"><span className="kicker">Age</span><span className="kpi-value">{hrs(r.launch.ageHours)}</span><span className="kpi-sub">{s.tradedMinutes.toLocaleString("en-US")} traded minutes{s.complete ? "" : " (recent part only)"}</span></div>
          <div className="kpi"><span className="kicker">Status · {def}<Info text="Alive: a real trade (definition met in 24 h, still trading at its hourly pace) within the last 6 hours." /></span><span className={`kpi-value ${s.alive ? "up" : "down"}`}>{s.alive ? "Alive" : s.everAlive ? "Dead" : "Never alive"}</span><span className="kpi-sub">{s.alive ? "real trading in the last 6 h" : s.everAlive ? `last real trade at ${hrs(s.lifetimeHours)}` : "no 24 h window met the definition"}</span></div>
          <div className="kpi"><span className="kicker">Cohort alive at this age</span><span className="kpi-value">{r.cohort?.atAge ? pct(r.cohort.atAge.survival) : "–"}</span><span className="kpi-sub">{r.cohort ? `${cohortName}, sample n=${r.cohort.pools.toLocaleString("en-US")}` : "no cohort data"}</span></div>
          <div className="kpi"><span className="kicker">Peak since minutes 5–15<Info text="Highest price that held for two traded minutes, against the volume-weighted price of minutes 5–15 (the Odds rule)." /></span><span className="kpi-value">{r.multiple ? `${r.multiple.toFixed(1)}×` : "–"}</span><span className="kpi-sub">{r.multiple ? "from the minute 5–15 price" : s.complete ? "no trade in minutes 5–15" : "history too long to read here"}</span></div>
          <div className="kpi"><span className="kicker">Price · FDV</span><span className="kpi-value" style={{ fontSize: 17 }}>{usd(r.priceUsd)}</span><span className="kpi-sub">FDV {usd(r.fdvUsd)}</span></div>
        </div>
      </div>

      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 10, boxShadow: "inset 0 2px 0 0 var(--acc)" }}>
        <p style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em" }}>
          <span style={{ background: "var(--sol-gradient)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{headline.big}</span>
        </p>
        <p className="section-note" style={{ margin: 0, fontSize: 15 }}>{headline.text}</p>
        {r.cohort && (
          <SurvivalChart curves={[{ launchpad: r.launch.launchpadId ?? "all", pools: r.cohort.pools, everAlivePct: r.cohort.everAlivePct, points: r.cohort.points }]} height={260}
            marker={{ hours: Math.max(1, s.alive ? r.launch.ageHours : s.everAlive ? s.lifetimeHours : 1), label: `$${r.symbol} · ${s.alive ? hrs(r.launch.ageHours) : s.everAlive ? `died ${hrs(s.lifetimeHours)}` : "never alive"}` }} />
        )}
        <span className="kpi-sub">The curve is the Kaplan–Meier survival of {cohortName} in our sample ({def}); the line marks this token. {r.sampleDays ? `Sample launched ${r.sampleDays.first.slice(0, 10)} to ${r.sampleDays.last.slice(0, 10)}.` : ""}</span>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: 22 }}>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Traits vs survival</h2><span className="kicker">Token Info now · bands from the daily sample ({r.launch.launchpadId === "pump-fun" ? "pump.fun" : "all launches, weighted"})</span></div>
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Trait</th><th>This token</th><th>Band ever alive</th><th>n</th></tr></thead>
            <tbody>
              {(traitSet?.traits ?? []).map((t) => {
                const v = t.id === "top10" ? r.traits.top10 : t.id === "dev" ? r.traits.devShare : r.traits.gtScore;
                const b = t.bands.find((x) => x.label === bandOf(t.id, v));
                return (<tr key={t.id} style={{ cursor: "default" }}><td>{t.label}</td><td style={{ textAlign: "left" }}>{v === null ? "–" : t.id === "gt" ? v.toFixed(0) : `${v.toFixed(1)}%`}</td><td>{b ? `${b.pct.toFixed(1)}% (${b.label})` : "–"}</td><td>{b ? b.n : "–"}</td></tr>);
              })}
              <tr style={{ cursor: "default" }}><td>Mint / freeze authority</td><td style={{ textAlign: "left" }}>{r.traits.mint ?? "–"} / {r.traits.freeze ?? "–"}</td><td colSpan={2} style={{ color: "var(--dim)" }}>off on every sampled token</td></tr>
            </tbody>
          </table>
          <span className="kpi-sub">This token&apos;s traits are read now, the bands at launch. Traits correlate with survival, they do not cause it. Holders: {r.traits.holders ?? "–"}.</span>
        </section>
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title">Pools</h2><span className="kicker">Top pools on CoinGecko</span></div>
          <table className="table" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Pool</th><th>DEX</th><th>Liquidity</th><th>24h volume</th><th>24h trades</th></tr></thead>
            <tbody>{r.pools.map((p) => (<tr key={p.address} style={{ cursor: "default" }}><td>{p.name}</td><td style={{ textAlign: "left" }}>{p.dex}</td><td>{usd(p.reserve)}</td><td>{usd(p.volume24)}</td><td>{p.tx24.toLocaleString("en-US")}</td></tr>))}</tbody>
          </table>
          <span className="kpi-sub">Measured from minute candles of the launch pool{r.pools.length > 1 ? " and the most liquid pool" : ""}; buyers are not visible in candles, so the buyer condition is not checked here (see Method).</span>
        </section>
      </div>
      <footer className="kpi-sub">Data by CoinGecko API (on-chain token, pools, minute OHLCV, Token Info). Live, cached 5 minutes.</footer>
    </div>
  );
}
