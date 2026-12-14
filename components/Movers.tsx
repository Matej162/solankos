"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { Mover } from "@/lib/server/overview";
import { TokenLogo } from "./TokenLogo";
import { Info } from "./Tooltip";

const THRESHOLDS: Array<[number, string]> = [[1e5, "$100k+"], [1e6, "$1M+"], [1e7, "$10M+"]];
/** Rows per side (Matej, 7 December 2026: top 10). */
const TOP = 10;
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${v.toFixed(0)}`);
export const coinPrice = (v: number | null) => (v === null ? "–" : v >= 1000 ? `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(4)}` : `$${v.toPrecision(3)}`);
const pct = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%`;
const href = (m: Mover) => `/token?coin=${encodeURIComponent(m.id)}`;

/**
 * Memecoin gainers and losers over 24 h as mirrored bars (losers left, gainers right, rank in the middle), filtered by
 * 24 h volume; a click opens the Token report. Bar length is on a log scale of the move, shared by both sides, so one
 * outlier does not flatten the rest.
 */
export function GainersLosers({ movers, asOf }: { movers: Mover[]; asOf?: string | null }) {
  const [min, setMin] = useState(1e5);
  const pool = useMemo(() => movers.filter((m) => (m.volume ?? 0) >= min && m.h24 !== null), [movers, min]);
  const gainers = pool.filter((m) => m.h24! > 0).sort((a, b) => b.h24! - a.h24!).slice(0, TOP);
  const losers = pool.filter((m) => m.h24! < 0).sort((a, b) => a.h24! - b.h24!).slice(0, TOP);
  const label = THRESHOLDS.find(([v]) => v === min)![1];
  const maxLog = Math.log10(1 + Math.max(1, ...[...gainers, ...losers].map((m) => Math.abs(m.h24!))));
  const width = (m: Mover) => `${Math.max(2, (Math.log10(1 + Math.abs(m.h24!)) / maxLog) * 100).toFixed(2)}%`;
  const rows = Array.from({ length: Math.max(gainers.length, losers.length) }, (_, i) => i);
  const coin = (m: Mover, side: "l" | "r") => (
    <Link prefetch={false} href={href(m)} className={`mv-coin mv-coin-${side}`}>{side === "r" && <TokenLogo src={m.image} symbol={m.symbol} size={18} />}<span>{m.symbol}</span>{side === "l" && <TokenLogo src={m.image} symbol={m.symbol} size={18} />}</Link>
  );
  return (
    <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="section-head etf-head">
        <h2 className="section-title">Top movers</h2>
        <Info text={`Solana memecoins: CoinGecko category “Solana Meme”, the 150 with the most 24 h volume${asOf ? `, as of ${asOf}` : ""}. The ${TOP} largest rises and falls in 24 h among those with at least the chosen 24 h volume. A click opens the Token report.`} />
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span className="mv-note">Log scale: outliers don&apos;t flatten the rest</span>
          <div className="seg" aria-label="Minimum 24 h volume">{THRESHOLDS.map(([v, l]) => (<button key={v} data-on={v === min} onClick={() => setMin(v)}>{l}</button>))}</div>
        </div>
      </div>
      {rows.length ? (
        <div className="mv-grid" role="table" aria-label="Top losers and gainers over 24 hours">
          <div className="mv-head" role="row"><span className="down">Top {TOP} losers</span><span className="kicker" style={{ textAlign: "center" }}>Rank</span><span className="up" style={{ textAlign: "right" }}>Top {TOP} gainers</span></div>
          {rows.map((i) => {
            const l = losers[i], g = gainers[i];
            return (
              <div key={i} className="mv-row" role="row">
                <div className="mv-side mv-left">
                  {l ? <><b className="down mv-pct">{pct(l.h24!)}</b><span className="mv-price">{coinPrice(l.price)}</span>{coin(l, "l")}<span className="mv-track mv-track-l"><i style={{ width: width(l), backgroundColor: "var(--down)" }} /></span></> : null}
                </div>
                <span className="mv-rank">{i + 1}</span>
                <div className="mv-side mv-right">
                  {g ? <><span className="mv-track"><i style={{ width: width(g), backgroundColor: "var(--up)" }} /></span>{coin(g, "r")}<span className="mv-price">{coinPrice(g.price)}</span><b className="up mv-pct">{pct(g.h24!)}</b></> : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : <p className="section-note" style={{ margin: 0 }}>None with {label} volume.</p>}
      {/* a phone (9 December 2026): two lists one after the other instead of the mirrored columns */}
      {rows.length > 0 && (
        <div className="mv-stack">
          {([["up", `Top ${TOP} gainers`, gainers], ["down", `Top ${TOP} losers`, losers]] as const).map(([tone, title, list]) => (
            <div key={tone} className="mv-stack-list">
              <b className={tone}>{title}</b>
              {list.map((m, i) => (
                <Link prefetch={false} key={m.id} href={href(m)} className="mv-stack-row">
                  <span className="mv-rank">{i + 1}</span>
                  <TokenLogo src={m.image} symbol={m.symbol} size={20} />
                  <span className="mv-stack-sym">{m.symbol}</span>
                  <b className={`${tone} mv-stack-pct`}>{pct(m.h24!)}</b>
                  <span className="mv-stack-price">{coinPrice(m.price)}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** A ranked list with a bar per row (Highest volume, Distance from ATH). */
function BarList({ rows }: { rows: Array<{ m: Mover; value: string; share: number; color: string; sub?: string }> }) {
  return (
    <div className="mv-list">
      {rows.map(({ m, value, share, color, sub }) => (
        <Link prefetch={false} key={m.id} href={href(m)} className="mv-list-row">
          <TokenLogo src={m.image} symbol={m.symbol} size={20} />
          <span className="mv-list-name"><b>{m.symbol}</b>{sub && <span className="etf-sub">{sub}</span>}</span>
          <span className="mv-track"><i style={{ width: `${Math.max(1.5, share * 100).toFixed(2)}%`, backgroundColor: color }} /></span>
          <b className="mv-list-value">{value}</b>
        </Link>
      ))}
    </div>
  );
}

/** The 10 Solana memecoins with the most 24 h trading volume (the same coins/markets response as the movers). */
export function HighestVolume({ movers }: { movers: Mover[] }) {
  const top = [...movers].filter((m) => m.volume !== null).sort((a, b) => b.volume! - a.volume!).slice(0, TOP);
  const max = top[0]?.volume ?? 1;
  return (
    <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="section-head etf-head"><h2 className="section-title">Highest volume</h2><Info text="Solana memecoins (CoinGecko category “Solana Meme”) with the most trading volume over the last 24 hours, in USD." /><span className="kicker" style={{ marginLeft: "auto" }}>24h</span></div>
      <BarList rows={top.map((m) => ({ m, value: usd(m.volume), share: m.volume! / max, color: "var(--acc)", sub: m.name }))} />
    </section>
  );
}

/** How far the largest Solana memecoins by market cap sit below their all-time high (ath in the same response). */
const ATH_POOL = 20;
export function AthDistance({ movers }: { movers: Mover[] }) {
  const [order, setOrder] = useState<"closest" | "furthest">("closest");
  const big = [...movers].filter((m) => m.marketCap && m.athChange !== null).sort((a, b) => b.marketCap! - a.marketCap!).slice(0, ATH_POOL);
  const top = [...big].sort((a, b) => (order === "closest" ? b.athChange! - a.athChange! : a.athChange! - b.athChange!)).slice(0, TOP);
  const athDay = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }) : "");
  return (
    <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="section-head etf-head">
        <h2 className="section-title">Distance from ATH</h2>
        <Info text={`The ${ATH_POOL} largest Solana memecoins by market cap among the 150 most traded (CoinGecko category “Solana Meme”): how far the price is below its all-time high, CoinGecko's ATH. Closest or furthest ${TOP}.`} />
        <div className="seg" style={{ marginLeft: "auto" }} aria-label="Closest or furthest from ATH">
          <button data-on={order === "closest"} onClick={() => setOrder("closest")}>Closest</button>
          <button data-on={order === "furthest"} onClick={() => setOrder("furthest")}>Furthest</button>
        </div>
      </div>
      <BarList rows={top.map((m) => ({ m, value: m.athChange! >= 0 ? "at ATH" : pct(m.athChange!), share: Math.min(1, Math.abs(m.athChange!) / 100), color: "var(--down)", sub: `ATH ${coinPrice(m.ath)} · ${athDay(m.athDate)}` }))} />
    </section>
  );
}
