"use client";
import { useState } from "react";
import { AreaChart, type Point } from "./AreaChart";

const RANGES = ["24H", "7D", "1M", "3M", "1Y", "ALL"] as const;
type Range = (typeof RANGES)[number];

/** SOL price with range buttons; other ranges are fetched from /api/market/sol (server-cached CoinGecko). */
export function SolPriceChart({ initial, initialRange = "1Y" }: { initial: Point[]; initialRange?: Range }) {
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
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <div className="seg range-seg" role="tablist" aria-label="Range">
          {RANGES.map((r) => (<button key={r} role="tab" aria-selected={r === range} data-on={r === range} onClick={() => choose(r)}>{r}</button>))}
        </div>
      </div>
      <div style={{ opacity: loading ? 0.5 : 1, transition: "opacity .15s" }}>
        <AreaChart points={cache[range] ?? []} label="SOL price" />
      </div>
    </div>
  );
}
