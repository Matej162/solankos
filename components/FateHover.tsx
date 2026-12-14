"use client";
import { useState } from "react";

/**
 * Hover (and tap) on the fate card's survival curve (15 December 2026, Matej): the age under the pointer and the curve's
 * value there, read as a step (the curve is flat between its points). Same axis as components/FateCard.tsx: log(1 + hours),
 * launch to 7 days. Values come from the curve the card already draws; nothing new is computed.
 */
const LOG_END = Math.log1p(168);
const X = (h: number) => (Math.log1p(Math.max(0, Math.min(168, h))) / LOG_END) * 100;
const ageWords = (h: number) => (h === 0 ? "launch" : h < 48 ? `${h} h` : `${+(h / 24).toFixed(1)} days`);

export function FateHover({ points, top = 1, unit }: { points: Array<{ hours: number; pct: number }>; top?: number; unit: "in100" | "pct" }) {
  const [at, setAt] = useState<{ i: number; left: number } | null>(null);
  if (points.length < 2) return null;
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const h = Math.expm1(frac * LOG_END);
    let i = -1;
    for (let k = 0; k < points.length; k++) if (points[k].hours <= h + 1e-9) i = k;
    if (i < 0 || h > points.at(-1)!.hours + 24) { setAt(null); return; }
    setAt({ i, left: frac * 100 });
  };
  const p = at ? points[at.i] : null;
  const value = p ? (unit === "in100" ? `${Math.round(p.pct * 100)} in 100 still alive` : `${+(p.pct * 100).toFixed(2)}% of launches alive`) : "";
  const y = p ? (1 - Math.max(0, Math.min(1, p.pct / top))) * 100 : 0;
  return (
    <div className="fc-hover" style={{ touchAction: "pan-y" }} onPointerMove={pick} onPointerDown={pick} onPointerLeave={(e) => { if (e.pointerType === "mouse") setAt(null); }}>
      {p && at && (
        <>
          <i className="fc-hover-line" style={{ left: `${X(p.hours)}%` }} />
          <i className="fc-hover-dot" style={{ left: `${X(p.hours)}%`, top: `${y}%` }} />
          <span className="fc-hover-tip" data-flip={at.left > 60 || undefined} style={{ left: `${X(p.hours)}%`, top: `${Math.min(y, 70)}%` }}>
            <b>{`at ${ageWords(p.hours)}`}</b>{value}
          </span>
        </>
      )}
    </div>
  );
}
