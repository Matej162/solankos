"use client";
import { useState } from "react";
import { AreaChart, type Point } from "./AreaChart";

const RANGES: Array<[string, number]> = [["1M", 30], ["3M", 90], ["1Y", 365], ["ALL", Infinity]];

/**
 * Solana memecoins market cap with range buttons in the card's head (as on SOL ETF; 8 December 2026). A range is
 * offered only when the series reaches back that far; "ALL" is always there.
 */
export function MemeCapChart({ points, head }: { points: Point[]; head?: React.ReactNode }) {
  const span = points.length > 1 ? (points.at(-1)!.t - points[0].t) / 86_400_000 : 0;
  const open = RANGES.filter(([, days]) => days === Infinity || days < span);
  const [range, setRange] = useState(open.find(([l]) => l === "1Y")?.[0] ?? "ALL");
  const days = RANGES.find(([l]) => l === range)![1];
  const last = points.at(-1)?.t ?? 0;
  const shown = days === Infinity ? points : points.filter((p) => p.t >= last - days * 86_400_000);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="section-head etf-head" style={{ flexWrap: "wrap" }}>{head}
        <div className="seg" role="tablist" aria-label="Range" style={{ marginLeft: "auto" }}>
          {open.map(([l]) => (<button key={l} role="tab" aria-selected={l === range} data-on={l === range} onClick={() => setRange(l)}>{l}</button>))}
        </div>
      </div>
      <AreaChart points={shown} label="Solana memecoins market cap" tipLabel="Market cap" />
    </div>
  );
}
