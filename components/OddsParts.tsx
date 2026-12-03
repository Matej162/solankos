"use client";
import { useState } from "react";
import { launchpadName } from "@/lib/launchpads";
import { Tooltip } from "./Tooltip";

type HourData = { launchpads: string[]; pools: number; hours: Array<{ hour: number; n: number; k: number }>; byHour: { pValue: number; minExpected: number } };

/** Ever alive by launch hour (UTC), 24 bars, with the test result in words. Bars with n < 30 are faded. */
export function LaunchHour({ data, def }: { data: HourData[]; def: string }) {
  const [i, setI] = useState(0);
  const d = data[i];
  const total = d.hours.reduce((s, h) => s + h.k, 0) / Math.max(1, d.hours.reduce((s, h) => s + h.n, 0));
  const max = Math.max(...d.hours.map((h) => (h.n ? h.k / h.n : 0)), total, 0.01);
  const who = d.launchpads.length > 1 ? "all launchpads except PumpSwap, pooled as sampled" : launchpadName(d.launchpads[0]);
  const significant = d.byHour.pValue < 0.05;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="seg range-seg" style={{ alignSelf: "flex-start" }}>
        {data.map((x, j) => (<button key={j} data-on={j === i} onClick={() => setI(j)}>{x.launchpads.length > 1 ? "All launches (pooled)" : launchpadName(x.launchpads[0])}</button>))}
      </div>
      <p className="section-note" style={{ margin: 0 }}>
        {significant
          ? `For ${who}, the share ever alive differs by launch hour (χ² p=${d.byHour.pValue.toFixed(3)}, n=${d.pools.toLocaleString("en-US")})${d.launchpads.length > 1 ? ", but the pooled sample mixes launchpads differently by hour, which can create the difference by itself" : ""}.`
          : `For ${who}, launch hour makes no significant difference to the chance of ever being alive (χ² p=${d.byHour.pValue.toFixed(2)}, n=${d.pools.toLocaleString("en-US")}, ${def}). The bars differ, but not more than chance would.`}
        {d.byHour.minExpected < 5 ? " Some hours have few tokens, so the test is approximate." : ""}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: 2, alignItems: "end", height: 150, borderBottom: "1px solid var(--line)", position: "relative" }} role="img" aria-label={`Share ever alive by launch hour, ${who}`}>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: `${(total / max) * 146}px`, borderTop: "1px dashed var(--muted)" }} aria-hidden />
        {d.hours.map((h) => {
          const share = h.n ? h.k / h.n : 0;
          return (
            <Tooltip key={h.hour} text={<>{String(h.hour).padStart(2, "0")}:00 UTC · {h.n ? `${(share * 100).toFixed(1)}% ever alive (${h.k} of ${h.n})` : "no tokens"}{h.n && h.n < 30 ? " · few tokens" : ""}</>}>
              <div tabIndex={0} style={{ width: "100%", height: Math.max(2, (share / max) * 146), background: "var(--acc)", borderRadius: "3px 3px 0 0", opacity: h.n >= 30 ? 0.9 : 0.35 }} />
            </Tooltip>
          );
        })}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: 2 }}>
        {d.hours.map((h) => (<span key={h.hour} className="mono" style={{ fontSize: 9.5, color: "var(--dim)", textAlign: "center" }}>{h.hour % 3 === 0 ? h.hour : ""}</span>))}
      </div>
      <span className="kpi-sub">Hour of launch in UTC. Dashed line: average {(total * 100).toFixed(1)}%. Faded bars: fewer than 30 tokens.</span>
    </div>
  );
}
