"use client";

/* A page that fails on the server (e.g. the database does not answer) shows this inside the sidebar, never a raw
 * error (15 December 2026, final audit). */
export default function WorkspaceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="content">
      <section className="panel panel-pad" style={{ display: "grid", gap: 12, maxWidth: 560 }}>
        <span className="kicker">Something went wrong</span>
        <h1 style={{ margin: 0, fontSize: 22 }}>This page could not load its data right now.</h1>
        <p style={{ margin: 0, color: "var(--muted)" }}>
          The data store or CoinGecko did not answer. Nothing is lost: try again in a minute.
        </p>
        <div><button type="button" className="btn" onClick={reset}>Try again</button></div>
      </section>
    </div>
  );
}
