"use client";
import { useState } from "react";

export type FaqItem = { q: string; a: React.ReactNode };

/**
 * Questions and answers at the foot of a page (5 December 2026): one open at a time, "+" / "−" on the right. The head
 * is "About <tab>" (6 December 2026), shown in small violet capitals; the answers use the full width. Every
 * answer is in the page's HTML (closed ones are only hidden), so search engines and the audit read them too.
 */
export function Faq({ items, title }: { items: FaqItem[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!items.length) return null;
  return (
    <section className="faq" aria-label={title}>
      <h2 className="faq-title">{title}</h2>
      <div className="faq-list">
        {items.map((it, i) => (
          <div key={it.q} className="faq-item" data-open={open === i}>
            <button className="faq-q" aria-expanded={open === i} aria-controls={`faq-a-${i}`} onClick={() => setOpen(open === i ? null : i)}>
              <span>{it.q}</span><span className="faq-icon" aria-hidden>{open === i ? "−" : "+"}</span>
            </button>
            <div id={`faq-a-${i}`} className="faq-a" role="region" hidden={open !== i}>{it.a}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
