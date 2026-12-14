"use client";
import { useState } from "react";
import { IconEmbed } from "./Icons";

/** "Embed": an iframe snippet for a chart that stays live (the embed page fetches fresh data itself). */
export function EmbedButton({ path, title, site }: { path: string; title: string; site?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  /* the public address from the server (lib/site.ts), never the deployment's own */
  const src = site ? `${site}${path}` : typeof window === "undefined" ? path : `${window.location.origin}${path}`;
  const code = `<iframe src="${src}" title="${title} · Solankos" width="100%" height="380" style="border:0;border-radius:12px" loading="lazy"></iframe>`;
  return (
    <div className="embed-btn" style={{ position: "relative" }}>
      <button className="btn" style={{ height: 28, fontSize: 12, padding: "0 10px" }} onClick={() => { setOpen(!open); setCopied(false); }} aria-expanded={open}><IconEmbed size={14} /> Embed</button>
      {open && (
        <div className="menu" style={{ top: 34, bottom: "auto", left: "auto", right: 0, width: 360 }}>
          <span className="menu-label">Embed this chart (stays live)</span>
          <textarea readOnly value={code} rows={4} className="input" style={{ height: "auto", padding: 8, fontSize: 11, lineHeight: 1.4, resize: "none" }} onFocus={(e) => e.currentTarget.select()} />
          <button className="btn btn-sol" onClick={() => { navigator.clipboard?.writeText(code); setCopied(true); }}>{copied ? "Copied" : "Copy code"}</button>
        </div>
      )}
    </div>
  );
}
