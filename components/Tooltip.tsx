"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const M = 8; // margin to the viewport's edge and to the trigger

/**
 * A small tooltip on hover or keyboard focus (8 December 2026: one rule for every tooltip in the app). It is measured
 * first, then placed so it stays in view: in the upper part of the screen (e.g. the KPI row at the top of a page) it
 * opens downward, lower down upward; when that side has no room it flips to the other. Across, it is centred on the
 * trigger and pushed back inside the viewport.
 */
export function Tooltip({ text, children, className }: { text: React.ReactNode; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<React.CSSProperties>({ left: 0, top: 0, visibility: "hidden" });
  useLayoutEffect(() => {
    if (!open || !ref.current || !tip.current) return;
    const r = ref.current.getBoundingClientRect();
    const { width: w, height: h } = tip.current.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const roomAbove = r.top - M - h >= M, roomBelow = r.bottom + M + h <= vh - M;
    const preferBelow = r.top < vh * 0.4;
    const below = preferBelow ? roomBelow || !roomAbove : !roomAbove && roomBelow;
    const left = Math.max(M, Math.min(r.left + r.width / 2 - w / 2, vw - M - w));
    const top = below ? Math.min(r.bottom + M, vh - M - h) : Math.max(M, r.top - M - h);
    setStyle({ left, top, visibility: "visible" });
  }, [open, text]);
  const show = () => setOpen(true);
  const hide = () => { setOpen(false); setStyle({ left: 0, top: 0, visibility: "hidden" }); };
  /* touch (9 December 2026): a tap opens it, a tap anywhere else closes it */
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setStyle({ left: 0, top: 0, visibility: "hidden" }); } };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <span ref={ref} className={className} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={show} style={className ? undefined : { display: "inline-flex" }}>
      {children}
      {open && typeof document !== "undefined" &&
        createPortal(
          <span ref={tip} role="tooltip" className="tip" data-show="true" style={style}>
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
