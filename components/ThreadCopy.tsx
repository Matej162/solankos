"use client";
import { useState } from "react";

/**
 * Weekly report, "Share on X" (8 December 2026): a preview of the short post (the week's summary with the link) and
 * "Post on X", which opens X with that text; under it, folded, the full thread as one list with "Copy thread". A
 * character count shows only on a post over X's 280.
 */
export function ShareOnX({ post, posts }: { post: string; posts: string[] }) {
  const [copied, setCopied] = useState(false);
  const all = posts.map((p, i) => `${i + 1}/${posts.length} ${p}`);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="share-post">
        <p style={{ margin: 0, whiteSpace: "pre-wrap", font: "400 14.5px/1.5 var(--font-geist), sans-serif" }}>{post}</p>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          {post.length > 280 ? <span className="mono" style={{ fontSize: 11, color: "var(--down)" }}>{post.length}/280</span> : <span />}
          <a className="btn btn-sol" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(post)}`} target="_blank" rel="noopener">Post on X</a>
        </div>
      </div>
      <details className="share-thread">
        <summary>Full thread ({posts.length} posts)</summary>
        <ol>
          {all.map((p, i) => (
            <li key={i}>
              <span>{p}</span>
              {p.length > 280 && <span className="mono" style={{ fontSize: 10.5, color: "var(--down)" }}>{p.length}/280</span>}
            </li>
          ))}
        </ol>
        <button type="button" className="btn" onClick={() => { navigator.clipboard?.writeText(all.join("\n\n")); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>{copied ? "Thread copied" : "Copy thread"}</button>
      </details>
    </div>
  );
}
