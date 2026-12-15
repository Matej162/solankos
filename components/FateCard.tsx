import Link from "next/link";
import { aboutHours, hoursText, LABEL_RULE, NO_LAUNCHPAD_INFO, type Fate, type FatePoint } from "@/lib/core/fate";
import { dexName } from "@/lib/core/pools";
import { gridLabel } from "@/lib/core/outlook";
import type { TraitRow } from "@/lib/core/token-traits";
import { Info } from "@/components/Tooltip";
import { FateHover } from "@/components/FateHover";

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
  /** no launch to place: the oldest top pool's date ("1 May 2026") */
  oldestPool: string | null;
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

/* the curve's details, in its "i" (14 December 2026): method, n and definition */
const curveInfo = (c: FateContext, sample: { launches: number; everAlive: number | null }) =>
  `Kaplan–Meier survival of ${c.lpName} tokens that ever had a real market${sample.everAlive !== null ? ` (${int(sample.everAlive)} of ${int(sample.launches)} sampled launches${c.sampleSpan ? `, ${c.sampleSpan}` : ""})` : ""}, in 100 at each age from launch. ${c.defName} definition: ${c.defBar} in a 24 h window. Drawn only while 5 or more tokens are alive.`;

function Foot() {
  return <div className="fc-foot">A record of similar tokens, not a forecast · <Link href="/method">How we measure</Link></div>;
}

/* A: alive (and a survivor: the same layout, past the curve) */
type AliveF = Exclude<Fate, { state: "DEAD" | "NO_MARKET_YET" | "NEVER_ALIVE" | "GRADUATED" | "ESTABLISHED" }>;
/* the cards an alive token shares with a token that has no real market (14 December 2026): traits and live signals */
type TraitsF = Pick<AliveF, "traits" | "traitsNote">;
type SignalsF = Pick<AliveF, "signals">;
function StateLine({ f, c }: { f: AliveF; c: FateContext }) {
  /* a survivor's status is its headline ("Survivor · 13+ days"), so no second status line (14 December 2026) */
  if (f.state === "SURVIVOR") return null;
  const age = f.ageHours;
  return (
    <div className="fc-state"><i className="fc-dot" data-s="alive" /><span className="fc-state-word up">Still alive</span>
      <span className="fc-state-age">{age !== null ? `· ${hoursText(age)} old` : "ageText" in f ? `· ${f.ageText} old` : c.oldestPool ? `· oldest pool ${c.oldestPool}` : ""}</span><Info text={LABEL_RULE} /></div>
  );
}

function Alive({ f, c }: { f: AliveF; c: FateContext }) {
  return (
    <>
      {f.view === "curve" ? <OnCurve f={f} c={c} /> : f.view === "past" ? <PastCurve f={f} c={c} /> : <NoCurve f={f} c={c} />}
      {f.graduate && f.view !== "none" && <GraduateLine g={f.graduate} c={c} />}
      <Traits f={f} c={c} />
      <Signals f={f} c={c} />
    </>
  );
}

function OnCurve({ f, c }: { f: Extract<AliveF, { view: "curve" }>; c: FateContext }) {
  const pts = f.curve, dl = f.dayLater, hl = f.halfLifeLeft;
  const age = f.ageHours ?? 0;
  const here = at(pts, f.gridHour);
  const last = pts.at(-1);
  const future = here && last ? `${steps(pts, f.gridHour)} L${(X(last.hours) * 10).toFixed(1)} 1000 L${(X(f.gridHour) * 10).toFixed(1)} 1000 Z` : "";
  const half = hl.kind === "within" ? f.gridHour + hl.approx : null;
  const later = dl.count && dl.to !== null ? dl.to : null;
  /* the two marks (14 December 2026, Matej): each label beside its own line, never across the other one. With both, the
   * left one opens to the left and the right one to the right; when there is no room for that, and always on a phone,
   * they go one under the other below the chart */
  const marks = [
    half !== null ? { h: half, g: false, text: `half of them gone by ~${aboutHours(half)}`, lines: [`half of them gone`, `by ~${aboutHours(half)} of age`] } : null,
    later !== null ? { h: later, g: true, text: `${gridLabel(later)} · ${dl.count!.text} left`, lines: [`${gridLabel(later)} · ${dl.count!.text}`, "of them left"] } : null,
  ].filter((m) => m !== null).sort((a, b) => a.h - b.h);
  const fits = marks.length < 2 || (X(marks[0].h) >= 24 && X(marks[1].h) <= 78);
  const flipOf = (k: number) => (marks.length === 2 ? k === 0 : X(marks[k].h) > 62);
  return (
    <div className="fc-main fc-main-a">
      <div className="fc-lead">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <StateLine f={f} c={c} />
        <div className="fc-headline">
          <span className="fc-big fc-grad">{f.headline.big}</span>
          <p className="fc-sentence">{nb(f.headline.text)}</p>
        </div>
        <div className="fc-half">
          <span className="fc-half-v">{hl.kind === "within" ? `~${aboutHours(Math.max(hl.approx, 1 / 60))}` : "–"}</span>
          <span className="fc-half-t">{nb(hl.text)}</span>
        </div>
        <span className="fc-note">{`${dl.count ? `${int(dl.count.k)} of ${int(dl.count.n)} tokens · ` : ""}${c.lpName} launches${c.sampleSpan ? `, ${c.sampleSpan}` : ""} · ${c.defName} definition`}</span>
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
            {marks.map((m, k) => (
              <span key={m.text}>
                <i className={`fc-vline${m.g ? " fc-vline-g" : ""}`} style={{ left: `${X(m.h)}%` }} />
                {fits && <span className="fc-mark fc-desk" data-flip={flipOf(k) || undefined} style={{ left: `${X(m.h)}%`, top: 6 }}>{m.lines[0]}<br />{m.lines[1]}</span>}
              </span>
            ))}
            {here && <><i className="fc-here" style={{ left: `${X(age)}%`, top: `${Y(here.pct)}%` }} /><span className="fc-here-l" style={{ left: `${X(age)}%`, top: `${Y(here.pct)}%` }}>{`this token · ${hoursText(age)}`}</span></>}
            <FateHover points={pts} unit="in100" />
          </div>
        ) : <p className="fc-empty">Too few tokens alive long enough for a curve yet.</p>}
        {marks.length > 0 && <ul className="fc-marks" data-always={!fits || undefined}>{marks.map((m) => <li key={m.text}><i data-g={m.g || undefined} />{m.text}</li>)}</ul>}
        <span className="fc-count-line">The shaded part shows what happened next to tokens that were alive at this token&apos;s age.<Info text={curveInfo(c, f.sample)} /></span>
      </figure>
    </div>
  );
}

/* past its launchpad's drawn curve: plain counts of all launches, the dot at its age (a graduate whose launch pool is
 * not listed: at its floor age), or at the curve's end when it is older than the curve */
function PastCurve({ f, c }: { f: Extract<AliveF, { view: "past" }>; c: FateContext }) {
  const pts = f.curve, last = pts.at(-1);
  const inside = last && f.livedAt < last.hours ? pts.find((p) => p.hours === f.livedAt) : undefined;
  const end = inside ?? last;
  return (
    <div className="fc-main fc-main-a fc-main-past">
      <div className="fc-lead">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <StateLine f={f} c={c} />
        <div className="fc-headline">
          <span className="fc-big fc-grad">{f.headline.big}{f.state === "SURVIVOR" && <Info text={LABEL_RULE} />}</span>
          <p className="fc-sentence">{nb(f.headline.text)}</p>
        </div>
        <span className="fc-note">{`${f.lived ? `${int(f.lived.k)} of ${int(f.lived.n)} ` : ""}${c.lpName} launches${c.sampleSpan ? `, ${c.sampleSpan}` : ""} · ${c.defName} definition`}</span>
      </div>
      {pts.length >= 2 && end && (
        <figure className="fc-fig">
          <figcaption className="fc-figcap"><b>{`${c.lpName} survival curve`}</b><span>still alive at each age, in 100 that ever had a real market</span></figcaption>
          <div className="fc-plot fc-plot-a">
            <Axes />
            <svg role="img" aria-label={`${c.lpName} survival curve of tokens that ever had a real market; ${c.sym} ${inside ? `is at ${f.ageText}` : `is past the curve's end at ${gridLabel(end.hours)}`}`} viewBox="0 0 1000 1000" preserveAspectRatio="none" className="fc-svg">
              <defs><linearGradient id="fc-p" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#9945FF" /><stop offset="1" stopColor="#14F195" /></linearGradient></defs>
              <path d={steps(pts)} fill="none" stroke="url(#fc-p)" strokeWidth={2.4} vectorEffect="non-scaling-stroke" />
            </svg>
            <i className="fc-here" style={{ left: `${X(end.hours)}%`, top: `${Y(end.pct)}%` }} />
            <span className="fc-here-l" data-flip={X(end.hours) > 70 || undefined} style={{ left: `${X(end.hours)}%`, top: `${Y(end.pct)}%` }}>{inside ? `this token · ${f.ageText}` : `this token is past our curve · ${f.ageText}`}</span>
            <FateHover points={pts} unit="in100" />
          </div>
          <span className="fc-count-line">{inside ? "The line shows how many tokens that ever had a real market were still alive at each age." : `The line shows how many tokens that ever had a real market were still alive at each age; this token has outlived the curve, which ends at ${gridLabel(last!.hours)}.`}<Info text={curveInfo(c, f.sample)} /></span>
        </figure>
      )}
    </div>
  );
}

/* no launchpad curve: an unsampled launchpad, a graduate whose launch pool is not listed, or no launch to place */
function NoCurve({ f, c }: { f: Extract<AliveF, { view: "none" }>; c: FateContext }) {
  const g = f.graduate;
  const days = f.ageHours !== null ? f.ageHours / 24 : f.oldestDays;
  return (
    <div className={`fc-main ${g ? "fc-main-d" : "fc-main-e"}`}>
      <div className="fc-lead fc-lead-e">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <StateLine f={f} c={c} />
        <span className="fc-big fc-grad">{f.headline.big}{f.state === "SURVIVOR" ? <Info text={LABEL_RULE} /> : !g && f.launchpad === null && <Info text={NO_LAUNCHPAD_INFO} />}</span>
        <p className="fc-sentence">{nb(f.headline.text)}{f.state === "SURVIVOR" && !g && f.launchpad === null && <Info text={NO_LAUNCHPAD_INFO} />}</p>
        {/* the age comparison only with a reliable age (14 December 2026): a floor from the oldest pool is no age */}
        {!g && days >= 7 && f.ageHours !== null && <AgeBars sym={c.sym} days={days} floor={false} />}
      </div>
      {g && <Liquidity L={g.liquidity} c={c} />}
    </div>
  );
}

/* an alive graduate on its curve: one line about graduates and its new pool against their median */
function GraduateLine({ g, c }: { g: NonNullable<AliveF["graduate"]>; c: FateContext }) {
  return (
    <div className="fc-sec fc-gradline">
      <div className="fc-sec-head"><span className="fc-sec-title">{`Graduated to ${dexName(g.liquidity.newPoolDex ?? "") || "a new pool"}${g.day ? ` · ${g.day}` : ""}`}</span><span className="fc-sec-note">Odds, after graduation · Launchpads, Graduation theater</span></div>
      <div className="fc-gradrow"><p className="fc-sentence">{nb(g.line)}</p><Liquidity L={g.liquidity} c={c} /></div>
    </div>
  );
}

type Liq = { usd: number | null; median: number | null; graduates: number; ratio: number | null };
function Liquidity({ L, c }: { L: Liq; c: FateContext }) {
  const max = Math.max(L.usd ?? 0, L.median ?? 0, 1e-12);
  const fmt = (r: number) => (r >= 10 ? r.toFixed(0) : r.toFixed(1));
  const lpName = c.lpName ?? "its launchpad";
  return (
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
  );
}

function AgeBars({ sym, days, floor, why }: { sym: string; days: number; floor: boolean; why?: string }) {
  return (
    <figure role="img" aria-label={`Age: our curves cover 7 days, $${sym} ${floor ? `${int(days)}+` : days.toFixed(1)} days`} className="fc-age">
      <div className="fc-age-row"><span>Our curves: the first 7 days after launch</span><div className="fc-age-bar"><i className="fc-age-7" style={{ width: `${Math.max(0.6, (7 / days) * 100)}%` }} /></div><b className="mono">7 days</b></div>
      <div className="fc-age-row"><span>{`$${sym}`}</span><div className="fc-age-bar"><i className="fc-age-me" /></div><b className="mono">{floor ? `${int(days)}+ days` : `${days.toFixed(1)} days`}</b></div>
      <figcaption>{"No curve to place it on; the Details below show how it trades today."}{floor && <Info text={why ?? `At least ${int(days)} days: its launch pool is not among its top pools, so the age counts from its oldest top pool on CoinGecko, which may be a re-index date.`} />}</figcaption>
    </figure>
  );
}

/* a group with fewer than 30 tokens on Odds (15 December 2026, Matej): no share ("5 of 5" read as 100%), only this */
const FEW: Record<string, (t: TraitRow) => string> = {
  gt: (t) => `Few tokens score ${t.band.replace(/^GT Score /, "").replace("70 or higher", "70+")} so far`,
  socials: (t) => `Few tokens ${t.band} so far`,
  dev: (t) => `Few tokens whose ${t.band} so far`,
  early: () => "Few tokens traded like this so far",
  momentum: () => "Few tokens with this momentum so far",
};
const fewText = (t: TraitRow) => (FEW[t.id] ?? (() => "Few tokens like this so far"))(t);

const MARK = { better: { s: "✓", w: "better group on Odds" }, worse: { s: "✗", w: "worse group on Odds" }, none: { s: "·", w: "no clear difference on Odds" } } as const;
const cap1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/* the outcome each trait is measured by on Odds, named once above the cards */
const OUTCOME: Record<string, string> = { gt: "ever had a real market", socials: "ever had a real market", dev: "ever had a real market", early: "still trading a day later", momentum: "doubled again" };
function Traits({ f, c }: { f: TraitsF; c: FateContext }) {
  const rows: TraitRow[] = f.traits;
  const outcomes = [...new Set(rows.map((t) => OUTCOME[t.id] ?? t.outcome))];
  /* the outcome each trait is measured against, as on Odds: the common one first, the others named by their trait */
  const main = outcomes.includes("ever had a real market") ? "ever had a real market" : outcomes[0];
  /* traits are measured on pump.fun tokens (Odds): said above the cards for any other launchpad (15 December 2026) */
  const measuredOn = f.traitsNote ?? (rows.length && c.lpName !== "pump.fun" ? "measured on pump.fun tokens" : null);
  const named = rows.filter((t) => (OUTCOME[t.id] ?? t.outcome) !== main).map((t) => `${t.id === "early" ? "early trading" : t.id === "momentum" ? "momentum" : t.name.toLowerCase()}: ${OUTCOME[t.id] ?? t.outcome}`);
  return (
    <div className="fc-sec">
      <div className="fc-sec-head">
        <span className="fc-sec-title">How tokens like this one did{measuredOn && <span className="fc-measured">{measuredOn}</span>}</span>
        <span className="fc-sec-note">{rows.length ? "Share that ever had a real market — tokens with this trait vs without. ✓ better · ✗ worse · · no clear difference." : ""}</span>
      </div>
      {rows.length ? (
        <ul className="fc-traits">
          {rows.map((t) => (
            <li key={t.id} className="fc-trait" data-mark={t.mark}>
              <span className="fc-tmark" role="img" aria-label={MARK[t.mark].w}>{MARK[t.mark].s}</span>
              <div className="fc-ttext">
                <b>{t.short}<Info text={t.about ? `${t.about} $${c.sym}'s score: ${t.value}${t.later ? ` (${t.later})` : ""}.${t.note ? ` No mark because ${t.note}.` : ""}` : `${t.name}: ${t.value}.${cap1(t.band)}: ${t.share} ${t.outcome}${t.other ? `; ${t.other.band}: ${t.other.share}` : ""} (Odds, ${f.traitsNote ? f.traitsNote.replace(/^measured on /, "") : "pump.fun tokens"}).${OUTCOME[t.id] && OUTCOME[t.id] !== "ever had a real market" ? ` Measured by a different outcome than the other cards: ${OUTCOME[t.id]}.` : ""}${t.later ? ` ${cap1(t.later)}.` : ""}${t.note ? ` No mark because ${t.note}.` : ""}`} /></b>
                {t.later && <span className="fc-tlater">{t.later}</span>}
                {t.few ? <span className="fc-tres fc-tfew">{fewText(t)}</span> : <span className="fc-tres"><b>{t.share}</b>{t.other ? <span className="fc-tvs">{` vs ${t.other.share} ${t.other.tag}`}</span> : null}</span>}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="fc-sec-empty">{`None of $${c.sym}'s launch traits can be read here: CoinGecko Token Info gives none of them, and its minute candles do not reach back to launch.`}</p>}
    </div>
  );
}

export const HOLDERS_SMALL_START = 20;
function Signals({ f, c }: { f: SignalsF; c: FateContext }) {
  const s = f.signals;
  const v = s.volume, h = s.holders, b = s.buySell24, t = s.tradersExited;
  const ratio = b?.ratio ?? null;
  const cards = [
    { k: "Volume trend", v: !v ? "–" : v.direction === "falling" ? `Half-life ${v.halfLifeHours! < 72 ? `${v.halfLifeHours!.toFixed(v.halfLifeHours! < 10 ? 1 : 0)} h` : `${(v.halfLifeHours! / 24).toFixed(1)} d`}` : v.direction === "rising" ? "Rising" : "Thin trading",
      s: !v ? "no hourly candles" : v.direction === "falling" ? "hourly volume falling, last 72 h" : v.direction === "rising" ? "hourly volume rose over the last 72 h" : `${v.tradedHours ?? 0} of the last 72 hours traded; 24 needed`, col: "var(--acc)", spark: spark(c.volumeSpark) },
    { k: "Holders", /* from a very small start (under HOLDERS_SMALL_START wallets) a percentage misleads: "from 1 to 518" (14 December 2026) */
      v: h && h.from === h.to ? `No change in ${h.days}\u00a0d` : h && h.from < HOLDERS_SMALL_START ? `${int(h.from)}\u00a0→\u00a0${int(h.to)}` : h && h.change !== null ? `${h.change >= 0 ? "+" : "−"}${Math.abs(h.change * 100).toFixed(Math.abs(h.change) >= 0.1 ? 0 : 1)}%\u00a0in ${h.days}\u00a0d` : c.holdersNow !== null ? int(c.holdersNow) : "–",
      s: h ? (h.from === h.to ? `no change in ${h.days} d · ${int(h.to)} wallet${h.to === 1 ? "" : "s"} now` : h.from < HOLDERS_SMALL_START ? `from ${int(h.from)} to ${int(h.to)} wallets in ${h.days} d` : `${int(h.to)} wallets now`) : c.holdersNow !== null ? "wallets now · no daily history yet" : "no holder data yet", col: h && h.from === h.to ? "var(--text2)" : h && h.change !== null && h.change < 0 ? "var(--down)" : "var(--up)", spark: spark(c.holdersSpark) },
    { k: "Buy / sell · 24 h", v: !b || b.buys + b.sells === 0 ? "No trades" : ratio === null ? "Buys only" : ratio >= 1 ? `Buyers ${ratio.toFixed(1)}:1` : `Sellers ${(1 / ratio).toFixed(1)}:1`,
      s: b ? `${int(b.buys)} buys, ${int(b.sells)} sells` : "", col: ratio !== null && ratio < 1 ? "var(--down)" : "var(--up)", spark: null },
    { k: "Top traders", v: t ? `${t.text} exited` : "–", s: t ? "of its top traders by realized PnL sold out fully" : "CoinGecko lists no top traders for it", col: "var(--text2)", spark: null },
  ];
  return (
    <div className="fc-sec fc-live">
      <div className="fc-sec-head fc-live-head"><span className="fc-sec-title">Live signals</span><span className="fc-live-tag">Right now · not part of our survival math</span></div>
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
  /* the dot sits on the curve at the age it died (15 December 2026: the curve is the Kaplan–Meier share now) */
  const p = at(pts, died);
  /* shaded: the launches already dead by the age it died (above the curve, launch to its death) */
  const upTo = pts.filter((q) => q.hours <= died);
  const top = niceTop(pts);
  /* "97 in 100 dead" sits in the shaded part, right-aligned to the death line (14 December 2026) */
  /* an early death leaves no room left of its line (15 December 2026, Matej): the label goes above the chart */
  const early = X(died) < 45;
  const deadArea = upTo.length ? `M0 0 L${steps(upTo, 0, top).slice(1)} L${(X(died) * 10).toFixed(1)} ${(Y(upTo.at(-1)!.pct, top) * 10).toFixed(1)} L${(X(died) * 10).toFixed(1)} 0 Z` : "";
  return (
    <div className="fc-main fc-main-b">
      <div className="fc-lead">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <div className="fc-state"><i className="fc-dot" data-s="dead" /><span className="fc-state-word down">{`Dead · last real trade ${c.ageText ? `${hoursText(f.diedAtHours)} after launch` : "long ago"}`}</span><Info text={LABEL_RULE} /></div>
        <span className="fc-big">{f.headline.big}</span>
        <p className="fc-sentence">{nb(f.headline.text)}</p>
        <span className="fc-note">{`${f.deadByThen ? `${int(f.deadByThen.k)} of ${int(f.deadByThen.n)} launches · ` : ""}launches that never had a real market count as dead · ${c.lpName ?? "its launchpad"}${c.sampleSpan ? `, ${c.sampleSpan}` : ""} · ${c.defName}`}</span>
      </div>
      {pts.length >= 2 && (
        <figure className="fc-fig">
          <figcaption className="fc-figcap"><b>{`${c.lpName} survival curve`}</b><span>{`% of all launches still alive · axis to ${pctLabel(top)}`}</span></figcaption>
          {f.deadByThen && early && <span className="fc-dead-top">{`${f.deadByThen.text} dead`} <span>{`by ${gridLabel(f.atGridHour)}`}</span></span>}
          <div className="fc-plot fc-plot-b">
            <Axes top={top} />
            <svg role="img" aria-label={`Share of all ${c.lpName} launches still alive at each age, with $${c.sym} dying at ${hoursText(f.diedAtHours)}`} viewBox="0 0 1000 1000" preserveAspectRatio="none" className="fc-svg">
              <path d={deadArea} fill="var(--down)" opacity={0.1} />
              <path d={steps(pts, 0, top)} fill="none" stroke="var(--text2)" strokeWidth={2.2} vectorEffect="non-scaling-stroke" />
            </svg>
            {f.deadByThen && !early && <span className="fc-dead-l" style={{ right: `${100 - X(died) + 1.2}%`, top: "16%", textAlign: "right" }}>{`${f.deadByThen.text} dead`}<br /><span>{`by ${gridLabel(f.atGridHour)}`}</span></span>}
            <i className="fc-vline fc-vline-d" style={{ left: `${X(died)}%` }} />
            {p && <i className="fc-died" style={{ left: `${X(died)}%`, top: `${Y(p.pct, top)}%` }} />}
            <span className="fc-mark fc-mark-d" data-flip={X(died) > 62 || undefined} style={{ left: `${X(died)}%`, top: 10 }}>{`$${c.sym} died · ${hoursText(f.diedAtHours)}`}</span>
          </div>
          <span className="fc-count">{`Share of all ${c.lpName} launches still alive at each age, never alive ones included · the axis stops at ${pctLabel(top)}, not 100% · drawn while 5+ are alive`}<Info text={`The weighted Kaplan–Meier curve of all sampled ${c.lpName} launches, as on Survival: the share that ever had a real market times the survival of those that did, so it can only fall. The number in the headline is a plain count: of the launches read at least ${gridLabel(f.atGridHour)}, how many were dead by then.`} /></span>
        </figure>
      )}
    </div>
  );
}

/* the launchpad's launches that never had a real market against those that did, one bar (14 December 2026, Matej:
 * instead of 100 dots), with this token's mark in the "never" part */
function NeverBar({ never, sym }: { never: { k: number; n: number; share: number }; sym: string }) {
  const grey = Math.round(never.share * 100);
  return (
    <figure className="fc-nbar-fig">
      <div className="fc-nbar" role="img" aria-label={`${grey} in 100 never had a real market, ${100 - grey} did; ${sym} is among those that never did`}>
        <i className="fc-nbar-never" style={{ width: `${grey}%` }} />
        <i className="fc-nbar-did" style={{ width: `${100 - grey}%` }} />
        <span className="fc-nbar-me" style={{ left: `${grey / 2}%` }} />
      </div>
      <figcaption className="fc-legend">
        <span><i className="fc-k-never" />{`${grey} never`}</span>
        <span><i className="fc-k-did" />{`${100 - grey} did`}</span>
        <span><i className="fc-k-me" />{`$${sym}`}</span>
      </figcaption>
    </figure>
  );
}

/* C: never alive (24 h or older) */
function Never({ f, c }: { f: F<"NEVER_ALIVE">; c: FateContext }) {
  const n = f.neverAlive;
  return (
    <>
      <div className="fc-main fc-main-c">
        <div className="fc-lead">
          <span className="fc-kicker">What usually happens to a token like this</span>
          <div className="fc-state"><i className="fc-dot" data-s="never" /><span className="fc-state-word muted">{`Never alive${c.ageText ? ` · ${c.ageText} since launch` : ""}`}</span><Info text={LABEL_RULE} /></div>
          <span className="fc-big">{f.headline.big}</span>
          <p className="fc-sentence">{nb(f.headline.text)}</p>
          {n && <NeverBar never={n} sym={c.sym} />}
          <span className="fc-def">{`No 24 h window ever reached ${c.defBar} (${c.defName} definition).`}</span>
          <span className="fc-note">{`${n ? `${int(n.k)} of ${int(n.n)} launches · ` : ""}${c.lpName ?? "its launchpad"}${c.sampleSpan ? `, ${c.sampleSpan}` : ""}`}</span>
        </div>
      </div>
      <Traits f={f} c={c} />
    </>
  );
}

/* No real market yet (14 December 2026, Matej): younger than 24 h and under the bar so far, not "never alive". The
 * launchpad's share that ever got a real market, its launch traits as for an alive token, and its live signals */
function NoMarketYet({ f, c }: { f: F<"NO_MARKET_YET">; c: FateContext }) {
  const e = f.everAlive;
  return (
    <>
      <div className="fc-main fc-main-c">
        <div className="fc-lead">
          <span className="fc-kicker">What usually happens to a token like this</span>
          <div className="fc-state"><i className="fc-dot" data-s="never" /><span className="fc-state-word muted">{`No real market yet${c.ageText ? ` · ${c.ageText} old` : ""}`}</span><Info text={LABEL_RULE} /></div>
          <span className="fc-title">No real market yet</span>
          {e && <span className="fc-big">{e.text}</span>}
          <p className="fc-sentence">{nb(e ? `${c.lpName} launches ever got a real market (${int(e.k)} of ${int(e.n)} in our sample).` : f.headline.text)}</p>
          <span className="fc-def">{`So far no 24 h window reached ${c.defBar} (${c.defName} definition); a token gets until it is 24 h old before we call it never alive.`}</span>
          {c.sampleSpan && <span className="fc-note">{`${c.lpName ?? "its launchpad"}, ${c.sampleSpan}`}</span>}
        </div>
      </div>
      <Traits f={f} c={c} />
      <Signals f={f} c={c} />
    </>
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
        <div className="fc-state"><i className="fc-dot" data-s="grad" /><span className="fc-state-word">{`Graduated to ${f.graduatedTo}${f.graduatedDay ? ` · ${f.graduatedDay}` : ""} · ${statusText === "Alive" ? "alive" : statusText === "Dead" ? "dead now" : "never had a real market there"}`}</span><Info text={LABEL_RULE} /></div>
        <span className="fc-big fc-big-d">{f.headline.big}</span>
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
        <span className="fc-note">{`${a ? `${int(a.measured)} ` : ""}${lpName} graduates priced on their new pool, as on Odds${f.graduatedShare ? ` · ${(f.graduatedShare.share * 100).toFixed(1)}% of ${lpName} launches graduated (${int(f.graduatedShare.k)} of ${int(f.graduatedShare.n)}, as on Launchpads)` : ""}`}<Info text={`Two bases, both from our sample. Doubled and 10×: the ${lpName} graduates we could price from their first price on the new pool (Odds, after graduation). The liquidity median: every ${lpName} graduate whose new pool's liquidity CoinGecko gave us (Launchpads, Graduation theater), so its count is larger.`} /></span>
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

/* E: established (alive, older than 30 days, with a coin page on CoinGecko) */
function Established({ f, c }: { f: F<"ESTABLISHED">; c: FateContext }) {
  const days = f.ageHours !== null ? f.ageHours / 24 : f.oldestDays;
  return (
    <div className="fc-main fc-main-e">
      <div className="fc-lead fc-lead-e">
        <span className="fc-kicker">What usually happens to a token like this</span>
        <div className="fc-state"><i className="fc-dot" data-s="alive" /><span className="fc-state-word up">{`Alive${c.hourTrades ? ` · ${int(c.hourTrades)} trades in the last hour` : ""}`}</span><Info text={LABEL_RULE} /></div>
        <span className="fc-big">{f.headline.big}</span>
        <p className="fc-sentence">{nb(f.headline.text)}</p>
      </div>
      {days >= 7 && f.ageHours !== null && <AgeBars sym={c.sym} days={days} floor={f.ageHours === null} why={f.oldestPoolAt !== null ? `At least ${int(days)} days: its launch pool is not among its top pools, so the age counts from its oldest top pool on CoinGecko (${new Date(f.oldestPoolAt * 1000).toUTCString().slice(5, 16)}), which may be a re-index date.` : undefined} />}
    </div>
  );
}

export function FateCard({ fate, ctx, statusText }: { fate: Fate; ctx: FateContext; statusText: string }) {
  return (
    <section aria-label="What usually happens to a token like this" className="fc" data-state={fate.state} data-status={statusText}>
      <i className="fc-top" aria-hidden="true" />
      {"view" in fate ? <Alive f={fate} c={ctx} />
        : fate.state === "DEAD" ? <Dead f={fate} c={ctx} />
          : fate.state === "NEVER_ALIVE" ? <Never f={fate} c={ctx} />
            : fate.state === "NO_MARKET_YET" ? <NoMarketYet f={fate} c={ctx} />
            : fate.state === "GRADUATED" ? <Graduated f={fate} c={ctx} statusText={statusText} />
              : <Established f={fate} c={ctx} />}
      <Foot />
    </section>
  );
}
