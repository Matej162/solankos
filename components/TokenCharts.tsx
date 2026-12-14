"use client";
import { useEffect, useRef, useState } from "react";
import { tipAt } from "@/lib/chart-tip";
import { Info } from "@/components/Tooltip";

/* Token report v2 charts (9 December 2026): live CoinGecko hourly candles and holder counts, nothing estimated. */

const useWidth = (fallback: number) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || fallback));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, width] as const;
};
const money = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(0)}`);
import { LIFE_MIN_POINTS, priceText } from "@/lib/core/token-metrics";
const when = (t: number) => new Date(t * 1000).toUTCString().slice(5, 22) + " UTC";

type Candle = { t: number; close: number; volume: number };
export type LifeView = { step: number; start: number; end: number; ended: boolean; diedAt: number | null; graduatedAt?: number | null; from: "launch" | "graduation"; source: "minutes" | "hours"; points: Candle[] };
const RANGE_LABEL = { LIFE: "life", "7D": "last 7 days", "30D": "last 30 days", ALL: "all time" } as const;
type ChartRange = keyof typeof RANGE_LABEL;
const STEP_WORDS: Record<number, string> = { 60: "1 min", 300: "5 min", 900: "15 min", 1800: "30 min", 3600: "hour", 14_400: "4 h", 86_400: "day" };
const span = (s: number) => { const h = s / 3600; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`; };

/**
 * Price and volume (Matej, 9 December 2026), with the range in the card's head:
 * - LIFE (14 December 2026): the token's life, launch to now, or for a dead or never-alive token to a little past its
 *   last trade, from candles the report already read (lib/server/token.ts lifeView); a dead token's death is marked
 *   and the time after it dimmed. The default for a token under 7 days (then 7D and 30D are grey) and for every dead
 *   or never-alive one;
 * - 7D: hourly, price of the top pool, volume of the top pools added up; the hours of the half-life fit (the last 72
 *   complete hours) brighter;
 * - 30D: the top pool's hourly candles in 4 h buckets (already read for the report, no call);
 * - ALL: the top pool's daily candles, one call only when picked (/api/token/candles, 60 s cache).
 * Crosshair (vertical at the candle, horizontal at the cursor) and a tooltip that follows the mouse, as on SOL ETF.
 */
export function PriceVolume({ week, month, pool, fitFrom, fitTo, sym, info, ageHours = null, life = null }: { week: Candle[]; month: Candle[]; pool: string | null; fitFrom: number; fitTo: number; sym: string; info: string; ageHours?: number | null; life?: LifeView | null }) {
  const [ref, width] = useWidth(640);
  const off7 = ageHours !== null && ageHours < 168, off30 = ageHours !== null && ageHours < 720;
  const hasLife = !!life && life.points.length >= LIFE_MIN_POINTS;
  /* a token under 7 days: its life is all there is, so no ALL */
  const ranges: ChartRange[] = hasLife ? (off7 ? ["LIFE", "7D", "30D"] : ["LIFE", "7D", "30D", "ALL"]) : ["7D", "30D", "ALL"];
  const [range, setRange] = useState<ChartRange>(hasLife ? "LIFE" : "7D");
  const [all, setAll] = useState<Candle[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [hover, setHover] = useState<{ i: number; mx: number; my: number } | null>(null);
  const pick = (r: ChartRange) => {
    setRange(r);
    setHover(null);
    if (r === "ALL" && !all && pool && state !== "loading") {
      setState("loading");
      fetch(`/api/token/candles?pool=${pool}`).then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
        .then((d: { points: Candle[] }) => { setAll(d.points); setState("idle"); }).catch(() => setState("error"));
    }
  };
  const isLife = range === "LIFE" && hasLife;
  const points = isLife ? life!.points : range === "7D" ? week : range === "30D" ? month : all ?? [];
  const H = 210, VH = 60, gap = 10, pad = { l: 8, r: 64, t: 10 };
  const step = isLife ? life!.step : range === "7D" ? 3600 : range === "30D" ? 14_400 : 86_400;
  /* a fixed axis for 7D and 30D (slots ending at the newest bucket), launch to end for LIFE, the whole history for ALL */
  const slots = isLife ? Math.max(2, Math.ceil((life!.end - life!.start) / step)) : range === "7D" ? 168 : range === "30D" ? 180 : Math.max(2, points.length ? Math.round((points.at(-1)!.t - points[0].t) / step) + 1 : 2);
  const t1 = isLife ? life!.end : points.length ? (range === "7D" ? Math.max(fitTo, points.at(-1)!.t) : points.at(-1)!.t) : 0;
  const t0 = isLife ? Math.min(life!.start, points[0]?.t ?? life!.start) : t1 - (slots - 1) * step;
  const lo = points.length ? Math.min(...points.map((p) => p.close)) : 0, hi = points.length ? Math.max(...points.map((p) => p.close)) : 1;
  const vmax = Math.max(1e-9, ...points.map((p) => p.volume));
  const plotW = width - pad.l - pad.r;
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * plotW;
  const y = (v: number) => pad.t + (1 - (v - lo) / Math.max(1e-12, hi - lo)) * (H - pad.t - 6);
  /* Life: the price holds until the next traded candle (a step), so a long quiet gap is not drawn as a slope */
  const line = points.map((p, i) => (i === 0 ? `M${x(p.t).toFixed(1)},${y(p.close).toFixed(1)}` : `${isLife ? `L${x(p.t).toFixed(1)},${y(points[i - 1].close).toFixed(1)}` : ""}L${x(p.t).toFixed(1)},${y(p.close).toFixed(1)}`)).join("") + (isLife && points.length ? `L${x(life!.end).toFixed(1)},${y(points.at(-1)!.close).toFixed(1)}` : "");
  const bw = Math.max(1, plotW / slots - 1);
  const total = H + gap + VH + 18;
  /* pointer events (14 December 2026): a mouse, and a tap or a drag on a phone */
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * width, my = e.clientY - r.top;
    if (!points.length || mx < pad.l || mx > width - pad.r || my > H + gap + VH) { setHover(null); return; }
    const i = points.reduce((b, p, k) => (Math.abs(x(p.t) - mx) < Math.abs(x(points[b].t) - mx) ? k : b), 0);
    setHover({ i, mx, my });
  };
  const hp = hover ? points[hover.i] : null;
  const first = points[0]?.t;
  const stepWords = STEP_WORDS[step] ?? `${Math.round(step / 60)} min`;
  const over = isLife && life!.ended;
  const died = isLife && life!.diedAt !== null ? life!.diedAt : null;
  const gradAt = isLife && life!.graduatedAt != null ? life!.graduatedAt : null;
  /* a graduate read from launch: its death counts from graduation, as on the fate card (14 December 2026) */
  const diedText = died === null ? "" : gradAt !== null && gradAt > life!.start + 60 && died >= gradAt ? `died ${span(died - gradAt)} after graduating` : `died · ${span(died - life!.start)}`;
  const diedRoom = diedText.length * 6.6 + 16;
  const axisNote = isLife ? `price and volume per ${stepWords}, ${life!.source === "minutes" ? "its own pools" : "top pool"}` : range === "7D" ? "volume per hour · brighter = last 72 h used for the half-life" : range === "30D" ? "price and volume per 4 h, top pool" : "price and volume per day, top pool";
  const day = (t: number) => new Date(t * 1000).toUTCString().slice(5, 16);
  /* a phone: the caption goes under the chart (it would run into "7d ago" and "now"), the tooltip stays in the card */
  const narrow = width < 560;
  /* ALL says where it really starts: the top pool's first daily candle (9 December 2026) */
  const month1 = (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const lifeWords = life ? (life.ended ? `${life.from} to last trade` : `${life.from} to now, ${span(life.end - life.start)}`) : "";
  const label = isLife ? `life, ${lifeWords}` : range === "ALL" && all && all.length ? `since ${month1(all[0].t)} (top pool)` : RANGE_LABEL[range];
  const infoText = isLife ? `${info} Life: the token's own trades from ${life!.from} ${over ? "to a little past its last trade" : "to now"}, from candles this report already read, about 100–300 points.${gradAt !== null ? " The green line is where it graduated to its new pool." : ""}${died ? " The mark is where it died by the definition: its last 24 h window with enough volume and traded minutes; the time after it is dimmed." : ""}` : range === "ALL" ? `${info} ALL is the history of the largest pool, not of the token: it starts when that pool was created, or when CoinGecko re-indexed it, so an older token may have traded earlier in other pools.` : info;
  const tipWhen = (t: number) => (range === "ALL" ? day(t) : isLife ? `${when(t)} · ${span(Math.max(0, t - life!.start))} after ${life!.from}` : when(t));
  return (
    /* the measured box is always there (the chart itself mounts later for ALL), so its width is right after loading */
    <div ref={ref} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="tk2-head">
        <b style={{ display: "inline-flex", alignItems: "center" }}>{`Price and volume, ${label}`}<Info text={infoText} /></b>
        <div className="seg">{ranges.map((r) => { const off = (r === "7D" && off7) || (r === "30D" && off30); return <button key={r} data-on={r === range} disabled={off} title={off ? `${sym} is younger than ${r === "7D" ? "7" : "30"} days` : undefined} onClick={() => pick(r)}>{r === "LIFE" ? "Life" : r}</button>; })}</div>
      </div>
      {range === "ALL" && state === "loading" ? <p className="tk2-empty">Reading daily candles…</p>
        : range === "ALL" && state === "error" ? <p className="tk2-empty">CoinGecko returned no daily candles for this pool.</p>
        : points.length < LIFE_MIN_POINTS ? <p className="tk2-empty">{range === "7D" ? "Too few trades in the last 7 days for a chart." : range === "30D" ? "Too few trades in the last 30 days for a chart." : "Too few daily candles for this pool for a chart."}</p>
        : (
          <div style={{ position: "relative" }}>
            <svg className="chart-svg" viewBox={`0 0 ${width} ${total}`} height={total} role="img" aria-label={`$${sym} price and volume, ${label}${died ? `, died ${span(died - life!.start)} after ${life!.from}` : ""}`} style={{ touchAction: "pan-y" }} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }}>
              <defs><linearGradient id="tk-pv" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#9945FF" /><stop offset="1" stopColor="#14F195" /></linearGradient></defs>
              {[hi, (hi + lo) / 2, lo].map((v) => (<g key={v}><line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text className="chart-axis" x={width - pad.r + 6} y={y(v) + 3.5}>{priceText(v)}</text></g>))}
              <path d={`${line}L${x(isLife ? life!.end : points.at(-1)!.t).toFixed(1)},${H}L${x(points[0].t).toFixed(1)},${H}Z`} fill="url(#tk-pv)" opacity={0.1} />
              <path d={line} fill="none" stroke="url(#tk-pv)" strokeWidth={2} strokeLinejoin="round" />
              {points.map((p) => {
                const h = Math.max(1, (p.volume / vmax) * VH);
                const bright = range !== "7D" || (p.t >= fitFrom && p.t < fitTo);
                return <rect key={p.t} x={x(p.t) - bw / 2} y={H + gap + VH - h} width={bw} height={h} rx={1} fill="var(--acc)" opacity={bright ? 0.85 : 0.3} />;
              })}
              {gradAt !== null && <>
                <line x1={x(gradAt)} x2={x(gradAt)} y1={pad.t - 6} y2={H + gap + VH} stroke="oklch(0.8 0.17 160)" strokeDasharray="4 3" strokeWidth={1.2} />
                {/* the label only inside the life (a pump.fun graduate's life starts at graduation, and the axis says so); it sits
                 * low and on the far side of the death line, so the two never meet */}
                {gradAt > t0 + 60 && <text className="chart-axis tk-grad" x={x(gradAt) + (died !== null && died > gradAt && x(died) - x(gradAt) < 80 ? -6 : 6)} y={H - 8} textAnchor={died !== null && died > gradAt && x(died) - x(gradAt) < 80 ? "end" : "start"}>graduated</text>}
              </>}
              {died !== null && <>
                <rect x={x(died)} y={pad.t - 6} width={Math.max(0, width - pad.r - x(died))} height={H + gap + VH - pad.t + 6} fill="var(--panel)" opacity={0.62} />
                <line x1={x(died)} x2={x(died)} y1={pad.t - 6} y2={H + gap + VH} stroke="var(--down)" strokeDasharray="4 3" strokeWidth={1.2} />
                <text className="chart-axis tk-died" x={x(died) + (x(died) > width - pad.r - diedRoom ? -6 : 6)} y={pad.t + 8} textAnchor={x(died) > width - pad.r - diedRoom ? "end" : "start"}>{diedText}</text>
              </>}
              <text className="chart-axis" x={pad.l} y={total - 3}>{isLife ? life!.from : range === "7D" ? "7d ago" : range === "30D" ? "30d ago" : day(first)}</text>
              {!narrow && <text className="chart-axis" x={pad.l + plotW / 2} y={total - 3} textAnchor="middle">{axisNote}</text>}
              <text className="chart-axis" x={width - pad.r} y={total - 3} textAnchor="end">{over ? `${span(life!.end - life!.start)} after ${life!.from}` : "now"}</text>
              {hover && hp && <>
                <line x1={x(hp.t)} x2={x(hp.t)} y1={pad.t} y2={H + gap + VH} stroke="var(--dim)" strokeDasharray="3 3" strokeWidth={1} />
                <line x1={pad.l} x2={width - pad.r} y1={hover.my} y2={hover.my} stroke="var(--dim)" strokeDasharray="3 3" strokeWidth={1} />
                <circle cx={x(hp.t)} cy={y(hp.close)} r={4} fill="var(--text)" stroke="var(--panel)" strokeWidth={2} />
              </>}
            </svg>
            {hover && hp && (
              <div className="etf-tip" style={narrow ? { left: Math.max(0, Math.min(hover.mx - 95, width - 190)), top: Math.max(0, hover.my - 100) } : { left: hover.mx > width - 220 ? hover.mx - 16 : hover.mx + 16, top: Math.max(0, Math.min(hover.my - 20, total - 90)), transform: hover.mx > width - 220 ? "translateX(-100%)" : undefined }}>
                <b>{tipWhen(hp.t)}</b>
                <span className="etf-tip-row"><span>Close</span><b>{priceText(hp.close)}</b></span>
                <span className="etf-tip-row"><span>{isLife ? `Volume (${stepWords})` : range === "7D" ? "Volume (1 h)" : range === "30D" ? "Volume (4 h)" : "Volume (1 d)"}</span><b>{money(hp.volume)}</b></span>
              </div>
            )}
            {narrow && <span className="src" style={{ display: "block", textAlign: "center", marginTop: 4 }}>{axisNote}</span>}
          </div>
        )}
    </div>
  );
}

/** Holder count per day (CoinGecko holders chart), a single line with a tooltip per day. */
export function HoldersLine({ points, label }: { points: Array<{ t: number; n: number }>; label: string }) {
  const [ref, width] = useWidth(300);
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return null;
  const H = 64, pad = 4;
  const lo = Math.min(...points.map((p) => p.n)), hi = Math.max(...points.map((p) => p.n));
  const x = (i: number) => pad + (i / (points.length - 1)) * (width - 2 * pad);
  const y = (n: number) => pad + (1 - (n - lo) / Math.max(1, hi - lo)) * (H - 2 * pad);
  const hp = hover !== null ? points[hover] : null;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <svg className="chart-svg" viewBox={`0 0 ${width} ${H}`} height={H} role="img" aria-label={label} tabIndex={0}
        style={{ touchAction: "pan-y" }} onPointerMove={(e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))))); }} onPointerDown={(e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))))); }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }} onFocus={() => setHover(points.length - 1)} onBlur={() => setHover(null)}>
        <path d={points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.n).toFixed(1)}`).join("")} fill="none" stroke="var(--acc)" strokeWidth={2} strokeLinejoin="round" />
        {hp && <circle cx={x(hover!)} cy={y(hp.n)} r={4} fill="var(--acc)" stroke="var(--panel)" strokeWidth={2} />}
      </svg>
      {hp && <div className="chart-tip" style={{ ...tipAt(x(hover!) / width, 0), width: 170 }}>{new Date(hp.t * 1000).toUTCString().slice(5, 16)}: {hp.n.toLocaleString("en-US")} holders</div>}
    </div>
  );
}
