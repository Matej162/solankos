"use client";

/* Last resort when the layout itself fails: a plain page with a way back, never a white screen (14 December 2026). */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0d10", color: "#e8eaed", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 480, padding: 24, display: "grid", gap: 12 }}>
          <strong style={{ fontSize: 20 }}>Solankos could not load right now.</strong>
          <span style={{ color: "#9aa0a6" }}>The data store or CoinGecko did not answer. Try again in a minute.</span>
          <div style={{ display: "flex", gap: 12 }}>
            <button type="button" onClick={reset} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #333", background: "#1a1d22", color: "inherit", cursor: "pointer" }}>Try again</button>
            {/* a full reload on purpose: the layout itself failed */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={{ padding: "8px 14px", color: "inherit" }}>Overview</a>
          </div>
        </main>
      </body>
    </html>
  );
}
