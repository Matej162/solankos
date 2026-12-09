"use client";

import { useState } from "react";

/** "Chart | Table" switch for a card head (9 December 2026): the same numbers as a chart or as a table. */
export function useChartTable() {
  const [table, setTable] = useState(false);
  const toggle = (
    <span className="dz-seg ct-seg" role="group" aria-label="Show as">
      <button type="button" className="mono" data-on={!table} aria-pressed={!table} onClick={() => setTable(false)}>CHART</button>
      <button type="button" className="mono" data-on={table} aria-pressed={table} onClick={() => setTable(true)}>TABLE</button>
    </span>
  );
  return { table, toggle };
}

/** Round axis for shares (0–1): a step of 0.5, 1, 2, 5, 10, 20 or 25 points, at most five gridlines above zero. */
export function shareAxis(max: number) {
  const step = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25].find((s) => max / s <= 4) ?? 0.25;
  const top = Math.min(1, Math.max(step, Math.ceil(max / step) * step));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
  const label = (v: number) => `${(v * 100).toFixed(step < 0.01 ? 1 : 0)}%`;
  return { top, ticks, label };
}
