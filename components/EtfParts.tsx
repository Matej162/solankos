"use client";
import { Tooltip } from "./Tooltip";

const usd = (v: number) => `${v < 0 ? "−" : "+"}$${Math.abs(v) >= 1e6 ? `${(Math.abs(v) / 1e6).toFixed(1)}M` : `${(Math.abs(v) / 1e3).toFixed(0)}k`}`;
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Daily net flows: green in, red out; a day SoSoValue did not publish is a hatched gap, never a zero bar. */
export function FlowBars({ days, funds }: { days: Array<{ date: string; value: number | null; reason?: string }>; funds: number }) {
  /* every fund reported exactly 0: we cannot tell a real zero from an unpublished day, so it is a gap (3 December 2026) */
  const gap = (reason?: string) => (reason === "all_zero" ? `all ${funds} funds reported 0 (shown as a gap)` : `not published${reason === "duplicate" ? " (copy of the previous day)" : ""}`);
  const max = Math.max(1, ...days.map((d) => Math.abs(d.value ?? 0)));
  const H = 90;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, gap: 2, height: H * 2, position: "relative" }} role="img" aria-label="Daily net flows of US spot SOL ETFs">
        <div style={{ position: "absolute", left: 0, right: 0, top: H, borderTop: "1px solid var(--line)" }} />
        {days.map((d) => (
          <Tooltip key={d.date} text={<>{day(d.date)}: {d.value === null ? gap(d.reason) : usd(d.value)}</>}>
            <div tabIndex={0} style={{ position: "relative", width: "100%", height: H * 2 }}>
              {d.value === null ? (
                <div style={{ position: "absolute", left: 0, right: 0, top: H - 10, height: 20, borderRadius: 3, background: "repeating-linear-gradient(45deg, var(--chip) 0 3px, transparent 3px 6px)", border: "1px dashed var(--line)" }} />
              ) : (
                <div style={{ position: "absolute", left: 0, right: 0, top: d.value >= 0 ? H - (d.value / max) * H : H, height: Math.max(2, (Math.abs(d.value) / max) * H), borderRadius: d.value >= 0 ? "3px 3px 0 0" : "0 0 3px 3px", background: d.value >= 0 ? "var(--up)" : "var(--down)" }} />
              )}
            </div>
          </Tooltip>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }} className="mono"><span style={{ fontSize: 10.5, color: "var(--dim)" }}>{days[0] ? day(days[0].date) : ""}</span><span style={{ fontSize: 10.5, color: "var(--dim)" }}>{days.at(-1) ? day(days.at(-1)!.date) : ""}</span></div>
      <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--text2)", flexWrap: "wrap" }}>
        <span><span style={{ display: "inline-block", width: 10, height: 10, background: "var(--up)", borderRadius: 2, marginRight: 6 }} />Net inflow</span>
        <span><span style={{ display: "inline-block", width: 10, height: 10, background: "var(--down)", borderRadius: 2, marginRight: 6 }} />Net outflow</span>
        <span><span style={{ display: "inline-block", width: 10, height: 10, background: "repeating-linear-gradient(45deg, var(--muted) 0 2px, transparent 2px 4px)", borderRadius: 2, marginRight: 6 }} />Gap: all funds reported 0, or not published (never drawn as zero)</span>
      </div>
    </div>
  );
}

/** Launches indexed per day (estimate from the sampled windows), bars. */
export function LaunchBars({ days }: { days: Array<{ date: string; launches: number; kind: string }> }) {
  const max = Math.max(1, ...days.map((d) => d.launches));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, gap: 3, alignItems: "end", height: 150, borderBottom: "1px solid var(--line)" }} role="img" aria-label="Memecoin launches indexed per day">
        {days.map((d) => (
          <Tooltip key={d.date} text={<>{day(d.date)}: ~{d.launches.toLocaleString("en-US")} launches indexed{d.kind === "backfill" ? " (rebuilt later: undercounts older days)" : ""}</>}>
            <div tabIndex={0} style={{ width: "100%", height: Math.max(2, (d.launches / max) * 146), background: "var(--acc)", opacity: d.kind === "backfill" ? 0.45 : 0.9, borderRadius: "3px 3px 0 0" }} />
          </Tooltip>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }} className="mono"><span style={{ fontSize: 10.5, color: "var(--dim)" }}>{days[0] ? day(days[0].date) : ""}</span><span style={{ fontSize: 10.5, color: "var(--dim)" }}>{days.at(-1) ? day(days.at(-1)!.date) : ""}</span></div>
    </div>
  );
}
