/**
 * Ticks of the logarithmic time axis on the survival charts (12 December 2026, Matej: equal visual gaps on every range).
 * On a log axis equal gaps mean a constant ratio between ticks; round labels and an axis that ends at 1 d, 3 d or 7 d
 * allow that only nearly, so the ticks step by about ×3: 1h · 3h · 8h · 1d · 3d · 7d. On 24H and 3D the gaps differ by
 * at most ~11%, on 7D the last one (3d → 7d) is ~17% shorter than the others.
 */
export const TIME_TICKS: Array<[number, string]> = [[1, "1h"], [3, "3h"], [8, "8h"], [24, "1d"], [72, "3d"], [168, "7d"]];
/** The ranges of the axis; a chart whose data end earlier still runs to the next one (no stretched axis). */
export const TIME_RANGES = [24, 72, 168];
export const ticksTo = (end: number) => TIME_TICKS.filter(([h]) => h <= end);
export const rangeFor = (lastHour: number) => TIME_RANGES.find((r) => r >= lastHour) ?? 168;

/**
 * 12 December 2026 (Matej): the 7D range (button and axis to 7 d) appears only once some launchpad has at least
 * `minAlive` tokens alive and observed at 7 d; until then the axis ends at 3 d and has no "7d" label.
 */
export const reaches7d = (curves: Array<{ points: Array<{ hours: number; atRisk: number }> }>, minAlive: number) =>
  curves.some((c) => c.points.some((p) => p.hours === 168 && p.atRisk >= minAlive));

/**
 * 12 December 2026 (Matej): the survival charts get an even, linear time axis from launch (0 h) to the range's end, with
 * ticks every 4 h on 24H, every 12 h on 3D and every day on 7D. TIME_SCALE switches back to the log axis above
 * (TIME_TICKS from 1 h) in one place, should the first hours turn out unreadable on the linear one.
 */
export const TIME_SCALE = "linear" as "linear" | "log";
const LINEAR_STEP: Record<number, number> = { 24: 4, 72: 12, 168: 24 };
const linearLabel = (h: number) => (h === 0 ? "0h" : h % 24 === 0 ? `${h / 24}d` : `${h}h`);
/** The axis' first hour: launch on the linear axis, 1 h on the log one (log 0 has no place). */
export const axisStart = () => (TIME_SCALE === "linear" ? 0 : 1);
/** Where hour h sits on an axis that ends at `end`, from 0 (left) to 1 (right). */
export const axisFrac = (h: number, end: number) => (TIME_SCALE === "linear" ? Math.max(0, h) / end : Math.log(Math.max(1, h)) / Math.log(end));
/** The labelled ticks of an axis that ends at `end`. */
export const axisTicks = (end: number): Array<[number, string]> => {
  if (TIME_SCALE === "log") return ticksTo(end);
  const step = LINEAR_STEP[end] ?? end / 6;
  return Array.from({ length: Math.round(end / step) + 1 }, (_, i) => i * step).map((h) => [h, linearLabel(h)] as [number, string]);
};
