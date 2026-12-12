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
