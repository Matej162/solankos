import type { CSSProperties } from "react";

/**
 * Where a chart's tooltip goes (6 December 2026), so it is never cut off: with the cursor in the left half of the chart
 * it sits to the right of the cursor, in the right half to its left; always inside the chart's box. `fx` is the
 * cursor's place across the chart (0 left, 1 right); `top` its distance from the chart's top in px (clamped to
 * `minTop`–`maxTop` when given, so a tooltip near the top or bottom edge stays inside).
 */
export function tipAt(fx: number, top: number, options: { gap?: number; minTop?: number; maxTop?: number } = {}): CSSProperties {
  const gap = options.gap ?? 14;
  const f = Math.min(1, Math.max(0, fx));
  const y = Math.min(options.maxTop ?? Infinity, Math.max(options.minTop ?? 0, top));
  return f < 0.5
    ? { left: `calc(${(f * 100).toFixed(3)}% + ${gap}px)`, right: "auto", top: y, transform: "none" }
    : { right: `calc(${((1 - f) * 100).toFixed(3)}% + ${gap}px)`, left: "auto", top: y, transform: "none" };
}
