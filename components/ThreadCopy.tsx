"use client";
import { useState } from "react";

/** The weekly X thread: each post with its length (X allows 280), copy all, or open the first post on X. */
export function ThreadCopy({ posts }: { posts: string[] }) {
  const [copied, setCopied] = useState(false);
  const all = posts.map((p, i) => `${i + 1}/${posts.length} ${p}`);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {all.map((p, i) => (
        <div key={i} style={{ border: "1px solid var(--line)", borderRadius: "var(--radius-md)", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.45 }}>{p}</span>
          <span className="mono" style={{ fontSize: 10.5, color: p.length > 280 ? "var(--down)" : "var(--dim)", alignSelf: "flex-end" }}>{p.length}/280</span>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-sol" onClick={() => { navigator.clipboard?.writeText(all.join("\n\n")); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>{copied ? "Thread copied" : "Copy X thread"}</button>
        <a className="btn" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(all[0] ?? "")}`} target="_blank" rel="noopener">Post the first on X</a>
      </div>
    </div>
  );
}

/** One post to copy (Weekly report head, 8 December 2026): "Copy for X", then "Copied" for a moment. */
export function CopyForX({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn btn-copyx" title={text} onClick={() => { navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
      {copied ? "Copied" : "Copy for X"}
    </button>
  );
}
