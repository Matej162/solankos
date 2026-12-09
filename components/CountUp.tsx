"use client";

import { useLayoutEffect, useRef } from "react";

/*
 * Count-up for a big number (Matej, 9 December 2026): the server renders the final text, so the page reads right without
 * JavaScript and for the audit; on the client the first number in the text runs from 0 to its value in about a second,
 * keeping its decimals, thousands separators and the text around it ("2.1%", "1,506", "1.6 h"). No animation under
 * prefers-reduced-motion or in a hidden tab.
 */
export function CountUp({ text, ms = 1000 }: { text: string; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const m = /(\d[\d,]*)(\.\d+)?/.exec(text);
    if (!el || !m) return;
    if (document.hidden || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
    const decimals = m[2] ? m[2].length - 1 : 0, commas = m[1].includes(",");
    const to = Number(m[1].replace(/,/g, "") + (m[2] ?? ""));
    const fmt = (v: number) => before + (commas ? v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v.toFixed(decimals)) + after;
    let raf = 0, t0 = 0;
    const step = (t: number) => {
      if (!t0) t0 = t;
      const p = Math.min(1, (t - t0) / ms), eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(to * eased);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    el.textContent = fmt(0);
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); el.textContent = text; };
  }, [text, ms]);
  return <span ref={ref}>{text}</span>;
}
