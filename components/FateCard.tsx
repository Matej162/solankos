import Link from "next/link";
import { aboutHours, hoursText, type Fate, type FatePoint } from "@/lib/core/fate";
import { gridLabel } from "@/lib/core/outlook";
import type { TraitRow } from "@/lib/core/token-traits";
import { Info } from "@/components/Tooltip";

/**
 * Token report v3, the fate card (13 December 2026, Matej; design/SP Token Report v3): what usually happened to tokens
 * like this one, in five states (lib/core/fate.ts). Every number comes from fate; this file only draws. Curves are drawn
 * only where 5+ tokens are alive (the curve rule), as steps (Kaplan–Meier and plain counts are flat between grid hours).
 */

type F<S extends Fate["state"]> = Extract<Fate, { state: S }>;
export type FateContext = {
  sym: string;
  /** the launchpad's name ("pump.fun"), or null */
  lpName: string | null;
  /** "Loose" / "Strict" */
  defName: string;
  /** "$500 volume and 10 traded minutes" */
  defBar: string;
  /** "launched 1 Dec to 12 Dec" */
  sampleSpan: string | null;
  ageText: string | null;
  hourTrades: number;
  holdersNow: number | null;
  /** hourly volume of the last 72 h and holders per day, for the live signals' small lines */
  volumeSpark: number[];
  holdersSpark: number[];
};

const int = (n: number) => Math.round(n).toLocaleString("en-US");
const usd = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(2)}`);
/* the time axis: log(1 + hours), launch to 7 days */
const X = (h: number) => (Math.log1p(Math.max(0, Math.min(168, h))) / Math.log1p(168)) * 100;
const Y = (p: number, top = 1) => (1 - Math.max(0, Math.min(1, p / top))) * 100;
/* a step line through the points, in the svg's 0–1000 box */
const steps = (pts: FatePoint[], from = 0, top = 1) => {
  const p = pts.filter((q) => q.hours >= from);
  return p.map((q, i) => `${i ? `L${(X(q.hours) * 10).toFixed(1)} ${(Y(p[i - 1].pct, top) * 10).toFixed(1)} ` : "M"}${(X(q.hours) * 10).toFixed(1)} ${(Y(q.pct, top) * 10).toFixed(1)}`).join(" ");
};
/* B's axis top (14 December 2026, Matej): the next round share above the curve's highest point, so a fall from 6 % is visible */
const NICE = [0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1];
const niceTop = (pts: FatePoint[]) => { const m = Math.max(0, ...pts.map((p) => p.pct)); return NICE.find((n) => n >= m * 1.08) ?? 1; };
const pctLabel = (v: number) => `${+(v * 100).toFixed(1)}%`;
/* "3 h", "2 days", "40 min" never break between number and unit */
const nb = (t: string) => t.replace(/(\d) (h|min|days?)\b/g, "$1\u00a0$2");
const at = (pts: FatePoint[], h: number) => pts.filter((p) => p.hours <= h).at(-1) ?? null;
const TICKS: Array<[number, string, boolean]> = [[0, "launch", false], [1, "1 h", true], [3, "3 h", false], [24, "1 d", true], [48, "2 d", true], [168, "7 d", true]];
const spark = (a: number[]) => {
  if (a.length < 2) return null;
  const lo = Math.min(...a), hi = Math.max(...a);
  return a.map((v, i) => `${i ? "L" : "M"}${((i / (a.length - 1)) * 1000).toFixed(0)} ${(1000 - ((v - lo) / (hi - lo || 1)) * 1000).toFixed(0)}`).join(" ");
};

function Axes({ mobileTicks = true, top = null }: { mobileTicks?: boolean; top?: number | null }) {
  /* A: in 100 (100, 50, 0); B: shares of the fitted top */
  const t = top ?? 1;
  const ticks = [t, t / 2, 0].map((p) => [p, top === null ? String(Math.round(p * 100)) : pctLabel(p)] as const);
  return (
    <>
      {ticks.map(([p, l]) => (
        <span key={l}><i className="fc-grid" style={{ top: `${Y(p, top ?? 1)}%` }} /><span className="fc-ytick" style={{ top: `${Y(p, top ?? 1)}%` }}>{l}</span></span>
      ))}
      {TICKS.map(([h, l, m]) => <span key={l} className="fc-xtick" data-desk={!m || !mobileTicks || undefined} style={{ left: `${X(h)}%` }}>{l}</span>)}
    </>
  );
}

function Foot() {
  return <div className="fc-foot">What happened to similar tokens in our sample. Not a forecast. <Link href="/method">How we measure</Link></div>;
}

/* A: alive and young */
function Alive({ f, c }: { f: F<"ALIVE_YOUNG">; c: FateContext }) {
  const pts = f.curve, dl = f.dayLater, hl = f.halfLifeLeft;
  const age = f.ageHours ?? 0;
  const here = at(pts, f.gridHour);
  const last = pts.at(-1);
  const future = here && last ? `${steps(pts, f.gridHour)} L${(X(last.hours) * 10).toFixed(1)} 1000 L${(X(f.gridHour) * 10).toFixed(1)} 1000 Z` : "";
  const half = hl.kind === "within" ? f.gridHour + hl.approx : null;
  const later = dl.count && dl.to !== null ? dl.to : null;
  const close = half !== null && later !== null && Math.abs(X(half) - X(later)) < 22;
  return (
    <>
      <div className="fc-main fc-main-a">
        <div className="fc-lead">
          <span className="fc-kicker">What usually happens to a token like this</span>
          <div className="fc-state"><i className="fc-dot" data-s="alive" /><span className="fc-state-word up">Still alive</span><span className="fc-state-age">{`· ${hoursText(age)} old`}</span></div>
          <div className="fc-headline">
            <span className="fc-big fc-grad">{f.headline.big}</span>
            <p className="fc-sentence">{nb(f.headline.text)}</p>
          </div>
          <div className="fc-half">
            <span className="fc-half-v">{hl.kind === "within" ? `~${aboutHours(Math.max(hl.approx, 1 / 60))}` : "–"}</span>
            <span className="fc-half-t">{nb(hl.text)}</span>
          </div>
          <span className="fc-note">{`${dl.count ? `${int(dl.count.k)} of ${int(dl.count.n)} tokens · ` : ""}${c.lpName} launches${c.sampleSpan ? `, ${c.sampleSpan}` : ""} · ${c.defName} definition · a record, not a forecast`}</span>
        </div>
        <figure className="fc-fig">
          <figcaption className="fc-figcap"><b>{`${c.lpName} survival curve`}</b><span>still alive at each age, in 100 that ever had a real market</span></figcaption>
          {pts.length >= 2 ? (
            <div className="fc-plot fc-plot-a">
              <Axes />
              <svg role="img" aria-label={`${c.lpName} survival curve of tokens that ever had a real market, with $${c.sym} at ${hoursText(age)}`} viewBox="0 0 1000 1000" preserveAspectRatio="none" className="fc-svg">
                <defs><linearGradient id="fc-a" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#9945FF" /><stop offset="1" stopColor="#14F195" /></linearGradient></defs>
                {future && <path d={future} fill="url(#fc-a)" opacity={0.22} />}
                <path d={steps(pts)} fill="none" stroke="var(--dim)" strokeWidth={1.5} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
                {here && <path d={steps(pts, f.gridHour)} fill="none" stroke="url(#fc-a)" strokeWidth={3} vectorEffect="non-scaling-stroke" />}
              </svg>
              {half !== null && <><i className="fc-vline fc-desk" style={{ left: `${X(half)}%` }} /><span className="fc-mark fc-desk" data-flip={X(half) > 62 || undefined} style={{ left: `${X(half)}%`, top: close ? 46 : 6 }}>{`half of them gone`}<br />{`by ~${aboutHours(half)} of age`}</span></>}
              {later !== null && <><i className="fc-vline fc-vline-g" style={{ left: `${X(later)}%` }} /><span className="fc-mark" data-flip={X(later) > 62 || undefined} style={{ left: `${X(later)}%`, top: 6 }}>{`${gridLabel(later)} · ${dl.count!.text}`}<br />of them left</span></>}
              {here && <><i className="fc-here" style={{ left: `${X(age)}%`, top: `${Y(here.pct)}%` }} /><span className="fc-here-l" style={{ left: `${X(age)}%`, top: `${Y(here.pct)}%` }}>{`this token · ${hoursText(age)}`}</span></>}
            </div>
          ) : <p className="fc-empty">Too few tokens alive long enough for a curve yet.</p>}
          <span className="fc-count">{`Shaded: what happened next · Kaplan–Meier, ${c.lpName} tokens that ever had a real market${f.sample.everAlive !== null ? ` (${int(f.sample.everAlive)} of ${int(f.sample.launches)} launches)` : ""} · drawn while 5+ are alive`}</span>
        </figure>
      </div>
      <Traits f={f} c={c} />
      <Signals f={f} c={c} />
    </>
  );
}

const MARK = { better: { s: "✓", w: "better group on Odds" }, worse: { s: "✗", w: "worse group on Odds" }, none: { s: "·", w: "no clear difference on Odds" } } as const;
const cap1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function Traits({ f, c }: { f: F<"ALIVE_YOUNG">; c: FateContext }) {
  const rows: TraitRow[] = f.traits;
  return (
    <div className="fc-sec">
      <div className="fc-sec-head">
        <span className="fc-sec-title">How tokens like this one did</span>
        <span className="fc-sec-note">{rows.length ? "in 100 pump.fun tokens on Odds · this token's group vs the other · ✓ better, ✗ worse, · no clear difference" : ""}</span>
      </div>
      {rows.length ? (
        <ul className="fc-traits">
          {rows.map((t) => (
            <li key={t.id} className="fc-trait" data-mark={t.mark}>
              <span className="fc-tmark" role="img" aria-label={MARK[t.mark].w}>{MARK[t.mark].s}</span>
              <div className="fc-ttext">
                <b>{t.short}<Info text={`${t.name}: ${t.value}. ${cap1(t.band)}: ${t.share} ${t.outcome}${t.other ? `; ${t.other.band}: ${t.other.share}` : ""} (Odds, pump.fun).${t.note ? ` No mark because ${t.note}.` : ""}`} /></b>
                <span className="fc-tres"><b>{t.share}</b>{` ${t.outcome}`}{t.other ? <span className="fc-tvs">{` · vs ${t.other.share}`}</span> : null}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="fc-sec-empty">{f.traitsNote ?? `None of $${c.sym}'s launch traits can be read here yet: they need its minute candles back to launch.`}</p>}
    </div>
  );
}

function Signals({ f, c }: { f: F<"ALIVE_YOUNG">; c: FateContext }) {
  const s = f.signals;
  const v = s.volume, h = s.holders, b = s.buySell24, t = s.tradersExited;
  const ratio = b?.ratio ?? null;
  const cards = [
    { k: "Volume trend", v: !v ? "–" : v.direction === "falling" ? `Half-life ${v.halfLifeHours! < 72 ? `${v.halfLifeHours!.toFixed(v.halfLifeHours! < 10 ? 1 : 0)} h` : `${(v.halfLifeHours! / 24).toFixed(1)} d`}` : v.direction === "rising" ? "Rising" : "Thin trading",
      s: !v ? "no hourly candles" : v.direction === "falling" ? "hourly volume falling, last 72 h" : v.direction === "rising" ? "hourly volume rose over the last 72 h" : `${v.tradedHours ?? 0} of the last 72 hours traded; 24 needed`, col: "var(--acc)", spark: spark(c.volumeSpark) },
    { k: "Holders", v: h && h.change !== null ? `${h.change >= 0 ? "+" : "−"}${Math.abs(h.change * 100).toFixed(Math.abs(h.change) >= 0.1 ? 0 : 1)}%\u00a0in ${h.days}\u00a0d` : c.holdersNow !== null ? int(c.holdersNow) : "–",
      s: h ? `${int(h.to)} wallets now` : c.holdersNow !== null ? "wallets now · no daily history yet" : "no holder data yet", col: h && h.change !== null && h.change < 0 ? "var(--down)" : "var(--up)", spark: spark(c.holdersSpark) },
    { k: "Buy / sell · 24 h", v: !b || b.buys + b.sells === 0 ? "No trades" : ratio === null ? "Buys only" : ratio >= 1 ? `Buyers ${ratio.toFixed(1)}:1` : `Sellers ${(1 / ratio).toFixed(1)}:1`,
      s: b ? `${int(b.buys)} buys, ${int(b.sells)} sells` : "", col: ratio !== null && ratio < 1 ? "var(--down)" : "var(--up)", spark: null },
    { k: "Top traders", v: t ? `${t.text} exited` : "–", s: t ? "of its top traders by realized PnL sold out fully" : "CoinGecko lists no top traders for it", col: "var(--text2)", spark: null },
  ];
  return (
    <div className="fc-sec fc-live">
      <div className="fc-sec-head fc-live-head"><span className="fc-sec-title">Live signals</span><span className="fc-live-tag">live, not measured against outcomes</span></div>
      <div className="fc-live-grid">
        {cards.map((x) => (
          <div key={x.k} className="fc-sig">
            <span className="fc-sig-k">{x.k}</span>
            <div className="fc-sig-row"><span className="fc-sig-v" style={{ color: x.col }}>{x.v}</span>{x.spark && <svg aria-hidden="true" viewBox="0 0 1000 1000" preserveAspectRatio="none" className="fc-spark"><path d={x.spark} fill="none" stroke={x.col} strokeWidth={2} vectorEffect="non-scaling-stroke" /></svg>}</div>
            <span className="fc-sig-s">{x.s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* B: dead */
function Dead({ f, c }: { f: F<"DEAD">; c: FateContext }) {
  const pts = f.curve;
  const died = Math.min(168, Math.max(0, f.diedAtHours));
  const p = at(pts, f.atGridHour);
  /* shaded: the launches already dead by the age it died (above the curve, launch to its death) */
  const upTo = pts.filter((q) => q.hours <= died);
  const top = niceTop(pts);
  /* "97 in 100 dead" sits in the shaded part, right-aligned to the death line (14 December 2026) */
  const deadArea = upTo.length ? `M0 0 L${steps(upTo, 0, top).slice(1)} L${(X(died) * 10).toFixed(1)} ${(Y(upTo.at(-1)!.pct, top) * 10).toFixed(1)} L${(X(died) * 10).toFixed(1)} 0 Z` : "";
  return (
    <div className="fc-main fc-main-b">
      <div className="fc-lead">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <div className="fc-state"><i className="fc-dot" data-s="dead" /><span className="fc-state-word down">{`Dead · last real trade ${c.ageText ? `${hoursText(f.diedAtHours)} after launch` : "long ago"}`}</span></div>
        <span className="fc-big">{f.headline.big}</span>
        <p className="fc-sentence">{nb(f.headline.text)}</p>
        <span className="fc-note">{`${f.deadByThen ? `${int(f.deadByThen.k)} of ${int(f.deadByThen.n)} launches · ` : ""}launches that never had a real market count as dead · ${c.lpName ?? "its launchpad"}${c.sampleSpan ? `, ${c.sampleSpan}` : ""} · ${c.defName} · a record, not a forecast`}</span>
      </div>
      {pts.length >= 2 && (
        <figure className="fc-fig">
          <figcaption className="fc-figcap"><b>{`${c.lpName} survival curve`}</b><span>{`% of all launches still alive · axis to ${pctLabel(top)}`}</span></figcaption>
          <div className="fc-plot fc-plot-b">
            <Axes top={top} />
            <svg role="img" aria-label={`Share of all ${c.lpName} launches still alive at each age, with $${c.sym} dying at ${hoursText(f.diedAtHours)}`} viewBox="0 0 1000 1000" preserveAspectRatio="none" className="fc-svg">
              <path d={deadArea} fill="var(--down)" opacity={0.1} />
              <path d={steps(pts, 0, top)} fill="none" stroke="var(--text2)" strokeWidth={2.2} vectorEffect="non-scaling-stroke" />
            </svg>
            {f.deadByThen && <span className="fc-dead-l" style={{ right: `${100 - X(died) + 1.2}%`, top: "16%", textAlign: "right" }}>{`${f.deadByThen.text} dead`}<br /><span>{`by ${gridLabel(f.atGridHour)}`}</span></span>}
            <i className="fc-vline fc-vline-d" style={{ left: `${X(died)}%` }} />
            {p && <i className="fc-died" style={{ left: `${X(died)}%`, top: `${Y(p.pct, top)}%` }} />}
            <span className="fc-mark fc-mark-d" data-flip={X(died) > 62 || undefined} style={{ left: `${X(died)}%`, top: 10 }}>{`$${c.sym} died · ${hoursText(f.diedAtHours)}`}</span>
          </div>
          <span className="fc-count">{`Plain counts: of all ${c.lpName} launches read that long, never alive ones included, the share alive at each age · the axis stops at ${pctLabel(top)}, not 100% · drawn while 5+ are alive`}</span>
        </figure>
      )}
    </div>
  );
}

/* C: never alive */
function Never({ f, c }: { f: F<"NEVER_ALIVE">; c: FateContext }) {
  const n = f.neverAlive;
  const grey = n ? Math.round(n.share * 100) : 0;
  return (
    <div className="fc-main fc-main-c">
      <div className="fc-lead">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <div className="fc-state"><i className="fc-dot" data-s="never" /><span className="fc-state-word muted">{`Never alive${c.ageText ? ` · ${c.ageText} since launch` : ""}`}</span></div>
        <span className="fc-big">{f.headline.big}</span>
        <p className="fc-sentence">{nb(f.headline.text)}</p>
        <span className="fc-def">{`No 24 h window ever reached ${c.defBar} (${c.defName} definition).`}</span>
        <span className="fc-note">{`${n ? `${int(n.k)} of ${int(n.n)} launches · ` : ""}${c.lpName ?? "its launchpad"}${c.sampleSpan ? `, ${c.sampleSpan}` : ""} · a record, not a forecast`}</span>
      </div>
      {n && (
        <figure className="fc-dots-fig">
          <div role="img" aria-label={`100 dots: ${grey} never had a real market, ${100 - grey} did`} className="fc-dots">
            {Array.from({ length: 100 }, (_, i) => <span key={i} data-on={i >= grey || undefined} data-me={i === Math.floor(grey / 2) || undefined} />)}
          </div>
          <figcaption className="fc-legend">
            <span><i className="fc-k-never" />{`${grey} never had a real market`}</span>
            <span><i className="fc-k-did" />{`${100 - grey} did`}</span>
            <span><i className="fc-k-me" />this token</span>
          </figcaption>
        </figure>
      )}
    </div>
  );
}

/* D: graduated */
function Graduated({ f, c, statusText }: { f: F<"GRADUATED">; c: FateContext; statusText: string }) {
  const a = f.afterGraduation, d = a?.doubled ?? null, t = a?.tenX ?? null;
  const cells = a ? Math.min(100, a.measured) : 0;
  const scale = a && a.measured > 100 ? a.measured / 100 : 1;
  const on = d ? Math.round(d.k / scale) : 0, ten = t ? Math.round(t.k / scale) : 0;
  const L = f.liquidity;
  const max = Math.max(L.usd ?? 0, L.median ?? 0, 1e-12);
  const fmt = (r: number) => (r >= 10 ? r.toFixed(0) : r.toFixed(1));
  const lpName = c.lpName ?? "its launchpad";
  return (
    <div className="fc-main fc-main-d">
      <div className="fc-lead">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <div className="fc-state"><i className="fc-dot" data-s="grad" /><span className="fc-state-word">{`Graduated · ${statusText === "Alive" ? "alive" : statusText === "Dead" ? "dead now" : `never had a real market${f.launchpad === "pump-fun" ? " after" : ""}`}`}</span></div>
        <span className="fc-big fc-big-d fc-grad">{f.headline.big}</span>
        <p className="fc-sentence">{nb(f.headline.text)}</p>
        {a && (
          <>
            <div role="img" aria-label={`${a.measured} graduates: ${d?.k ?? 0} doubled, ${t?.k ?? 0} reached 10 times`} className="fc-squares">
              {Array.from({ length: cells }, (_, i) => <span key={i} data-on={i < on || undefined} data-ten={i < ten || undefined} />)}
            </div>
            <div className="fc-legend fc-legend-row">
              <span><i className="fc-k-did" />{`doubled (${int(d?.k ?? 0)})`}</span>
              <span><i className="fc-k-never" />{`did not (${int(a.measured - (d?.k ?? 0))})`}</span>
              <span><i className="fc-k-ten" />{`reached 10× (${int(t?.k ?? 0)})`}</span>
              {scale > 1 && <span>{`1 square ≈ ${fmt(scale)} graduates`}</span>}
            </div>
          </>
        )}
        <span className="fc-note">{`${a ? `${int(a.measured)} ` : ""}${lpName} graduates priced on their new pool, as on Odds${f.graduatedShare ? ` · ${f.graduatedShare.text} ${lpName} launches graduated` : ""} · a record, not a forecast`}<Info text={`Two bases, both from our sample. Doubled and 10×: the ${lpName} graduates we could price from their first price on the new pool (Odds, after graduation). The liquidity median: every ${lpName} graduate whose new pool's liquidity CoinGecko gave us (Launchpads, Graduation theater), so its count is larger.`} /></span>
      </div>
      <div className="fc-liq">
        <b>New-pool liquidity</b>
        {L.usd !== null ? (
          <>
            <div className="fc-liq-row"><div className="fc-liq-top"><span>This token</span><b className="mono">{usd(L.usd)}</b></div><div className="fc-bar"><i className="fc-bar-me" style={{ width: `${Math.max(1, (L.usd / max) * 100)}%` }} /></div></div>
            {L.median !== null && <div className="fc-liq-row"><div className="fc-liq-top"><span>{`Median of ${int(L.graduates)} graduates`}</span><b className="mono">{usd(L.median)}</b></div><div className="fc-bar"><i className="fc-bar-med" style={{ width: `${Math.max(1, (L.median / max) * 100)}%` }} /></div></div>}
            <span className="fc-liq-t">{L.ratio === null ? `Too few ${lpName} graduates with a known new-pool liquidity for a median.` : L.ratio >= 1 ? `About ${fmt(L.ratio)}× the median graduate's.` : `About ${L.ratio >= 0.1 ? `${Math.round(L.ratio * 100)}%` : `1/${fmt(1 / L.ratio)}`} of the median graduate's.`}</span>
          </>
        ) : <span className="fc-liq-t">Its new pool is not among the top pools CoinGecko lists for it.</span>}
      </div>
    </div>
  );
}

/* E: established, or past the curves */
function Established({ f, c }: { f: F<"ESTABLISHED">; c: FateContext }) {
  const days = f.reason === "notNewLaunch" ? f.oldestDays : f.reason === "olderThanCurves" && f.ageHours !== null ? f.ageHours / 24 : null;
  return (
    <div className="fc-main fc-main-e">
      <div className="fc-lead fc-lead-e">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <div className="fc-state"><i className="fc-dot" data-s="alive" /><span className="fc-state-word up">{`Alive${c.hourTrades ? ` · ${int(c.hourTrades)} trades in the last hour` : ""}`}</span></div>
        <span className="fc-big">{f.headline.big}</span>
        <p className="fc-sentence">{nb(f.headline.text)}</p>
      </div>
      {days !== null && days >= 7 && (
        <figure role="img" aria-label={`Age: our curves cover 7 days, $${c.sym} ${f.reason === "notNewLaunch" ? `${int(days)}+` : days.toFixed(1)} days`} className="fc-age">
          <div className="fc-age-row"><span>Our curves: the first 7 days after launch</span><div className="fc-age-bar"><i className="fc-age-7" style={{ width: `${Math.max(0.6, (7 / days) * 100)}%` }} /></div><b className="mono">7 days</b></div>
          <div className="fc-age-row"><span>{`$${c.sym}`}</span><div className="fc-age-bar"><i className="fc-age-me" /></div><b className="mono">{f.reason === "notNewLaunch" ? `${int(days)}+ days` : `${days.toFixed(1)} days`}</b></div>
          <figcaption>{"No curve to place it on; the Details below show how it trades today."}{f.reason === "notNewLaunch" && <Info text={`At least ${int(days)} days: its launch pool is not among its top pools, so the age counts from its oldest top pool on CoinGecko (${new Date(f.oldestPoolAt! * 1000).toUTCString().slice(5, 16)}), which may be a re-index date.`} />}</figcaption>
        </figure>
      )}
    </div>
  );
}

export function FateCard({ fate, ctx, statusText }: { fate: Fate; ctx: FateContext; statusText: string }) {
  return (
    <section aria-label="What usually happens to a token like this" className="fc" data-state={fate.state} data-status={statusText}>
      <i className="fc-top" aria-hidden="true" />
      {fate.state === "ALIVE_YOUNG" ? <Alive f={fate} c={ctx} />
        : fate.state === "DEAD" ? <Dead f={fate} c={ctx} />
          : fate.state === "NEVER_ALIVE" ? <Never f={fate} c={ctx} />
            : fate.state === "GRADUATED" ? <Graduated f={fate} c={ctx} statusText={statusText} />
              : <Established f={fate} c={ctx} />}
      <Foot />
    </section>
  );
}
