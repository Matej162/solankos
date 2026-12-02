"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type Def = "strict" | "default";
const TEXT: Record<Def, string> = {
  default: "Alive in a 24 h window: ≥ 500 $ volume, ≥ 10 trades, ≥ 3 buyers.",
  strict: "Alive in a 24 h window: ≥ 5,000 $ volume, ≥ 25 trades, ≥ 10 buyers.",
};

/** "Definition: Strict ▾" — chooses the survival definition for analysis pages (cookie, so the server renders it). */
export function DefinitionToggle({ value }: { value: Def }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const choose = (d: Def) => {
    document.cookie = `pulse_def=${d}; path=/; max-age=31536000; samesite=lax`;
    setOpen(false);
    router.refresh();
  };
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button className="btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} style={{ height: 30, fontSize: 12.5 }}>
        <span style={{ color: "var(--dim)" }}>Definition:</span> {value === "strict" ? "Strict" : "Default"} <span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="menu" role="listbox" style={{ top: 36, bottom: "auto", left: "auto", right: 0, width: 280 }}>
          {(["strict", "default"] as const).map((d) => (
            <button key={d} role="option" aria-selected={d === value} className="menu-link" onClick={() => choose(d)} style={{ display: "flex", flexDirection: "column", gap: 3, padding: "6px 4px" }}>
              <span style={{ fontWeight: 600, color: d === value ? "var(--text)" : "var(--text2)" }}>{d === "strict" ? "Strict" : "Default"}{d === value ? " ✓" : ""}</span>
              <span style={{ fontSize: 12, color: "var(--dim)" }}>{TEXT[d]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
