"use client";
import { useState } from "react";
import { AreaChart, type Point } from "./AreaChart";

const RANGES = ["24H", "7D", "1M", "3M", "1Y", "ALL"] as const;
type Range = (typeof RANGES)[number];

/** SOL price with range buttons in the card's head (as on SOL ETF); other ranges are fetched from /api/market/sol
 * (server-cached CoinGecko). */
export function SolPriceChart({ initial, initialRange = "1Y", head }: { initial: Point[]; initialRange?: Range; head?: React.ReactNode }) {
  const [range, setRange] = useState<Range>(initialRange);
  const [cache, setCache] = useState<Partial<Record<Range, Point[]>>>({ [initialRange]: initial });
  const [loading, setLoading] = useState(false);
  const choose = async (r: Range) => {
    setRange(r);
    if (cache[r]) return;
    setLoading(true);
    try {
      const data = (await (await fetch(`/api/market/sol?range=${r}`)).json()) as { points: Point[] };
      setCache((c) => ({ ...c, [r]: data.points }));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="section-head etf-head" style={{ flexWrap: "wrap" }}>{head}
        <div className="seg" role="tablist" aria-label="Range" style={{ marginLeft: "auto" }}>
          {RANGES.map((r) => (<button key={r} role="tab" aria-selected={r === range} data-on={r === range} onClick={() => choose(r)}>{r}</button>))}
        </div>
      </div>
      <div style={{ opacity: loading ? 0.5 : 1, transition: "opacity .15s" }}>
        <AreaChart points={cache[range] ?? []} label="SOL price" />
      </div>
    </div>
  );
}
