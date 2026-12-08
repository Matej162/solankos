import { Info } from "./Tooltip";

/** Small legend under the memecoin chart (8 December 2026): what the dashed part of the line is. */
export function ReconLegend({ measuredFrom, top = 50 }: { measuredFrom: string | null; top?: number }) {
  const from = measuredFrom ? new Date(Date.parse(measuredFrom)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : null;
  return (
    <span className="chart-legend">
      <svg width="22" height="8" aria-hidden="true"><line x1="0" x2="22" y1="4" y2="4" stroke="var(--spark)" strokeWidth="2" strokeDasharray="5 4" /></svg>
      dashed = estimated{from ? ` before ${from}` : ""}
      <Info text={`Estimated from today's top ${top} memecoins, so the past is understated (coins that faded are missing).${from ? ` From ${from} the solid line is the category's own daily value.` : ""}`} />
    </span>
  );
}
