"use client";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

/** A small tooltip on hover or keyboard focus, placed above the trigger (below when there is no room). */
export function Tooltip({ text, children }: { text: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ x: r.left + r.width / 2, y: r.top < 60 ? r.bottom + 8 : r.top - 8, below: r.top < 60 });
  };
  return (
    <span ref={ref} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)} style={{ display: "inline-flex" }}>
      {children}
      {pos && typeof document !== "undefined" &&
        createPortal(
          <span role="tooltip" className="tip" data-show="true" style={{ left: Math.max(8, Math.min(pos.x, window.innerWidth - 150)), top: pos.y, transform: `translate(-50%, ${pos.below ? "0" : "-100%"})` }}>
            {text}
          </span>,
          document.body
        )}
    </span>
  );
}

/** "i" marker with a tooltip, for definitions next to a label. */
export function Info({ text }: { text: React.ReactNode }) {
  return (
    <Tooltip text={text}>
      {/* the text is also the label, so screen readers and the audit (server HTML) read it without hovering */}
      <span className="info-dot" tabIndex={0} aria-label={typeof text === "string" ? text : "More information"}>i</span>
    </Tooltip>
  );
}
