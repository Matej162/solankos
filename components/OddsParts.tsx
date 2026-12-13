"use client";
import { LaunchpadLabel } from "@/components/LaunchpadMark";
import { useState } from "react";
import { launchpadName } from "@/lib/launchpads";
import { Info, Tooltip } from "./Tooltip";
import { shareAxis, useChartTable } from "./ChartTable";
import { defLabel, DEFINITIONS } from "@/lib/core/survival-rules";

type HourData = { launchpads: string[]; pools: number; hours: Array<{ hour: number; n: number; k: number }>; byHour: { pValue: number; minExpected: number } };

/** Ever alive by launch hour (UTC), 24 bars, with the test result in words. Bars with n < 30 are faded. */
export function LaunchHour({ data, def, head }: { data: HourData[]; def: string; head?: React.ReactNode }) {
  const [i, setI] = useState(0);
  const { table, toggle } = useChartTable();
  const d = data[i];
  const total = d.hours.reduce((s, h) => s + h.k, 0) / Math.max(1, d.hours.reduce((s, h) => s + h.n, 0));
  const max = Math.max(...d.hours.map((h) => (h.n ? h.k / h.n : 0)), total, 0.01);
  /* a value axis on the left (9 December 2026); bars scale to its round top */
  const axis = shareAxis(max), H = 230; // taller (12 December 2026)
  const yPx = (v: number) => (v / axis.top) * H;
  const who = launchpadName(d.launchpads[0]);
  const significant = d.byHour.pValue < 0.05;
  /* 13 December 2026 (Matej): a short answer first ("No." / "Yes."), then what the test compared */
  const rule = DEFINITIONS[def === "strict" ? "strict" : "default"];
  const p = d.byHour.pValue;
  const pText = significant ? (p < 0.001 ? "p<0.001" : `p=${p.toFixed(3)}`) : `p=${p.toFixed(2)}`;
  const largest = d.launchpads[0] === "pump-fun" ? ", the largest launchpad" : "";
  const info = `Why only ${who}: the other launchpads have far fewer tokens per launch hour in our sample, so a test on them would miss all but a large effect; and they launch at different hours, so a pooled chart would show the mix of launchpads, not the hour. The test: a χ² test across the 24 UTC hours; p is how likely differences this large would be if the hour did not matter, and under 0.05 counts as a real difference. Ever had a real market: at some point at least ${rule.minVolumeUsd.toLocaleString("en-US")} of volume and ${rule.minTrades} traded minutes within 24 hours (${defLabel(def)} definition).`;
  return (
    <>
      {head && <div className="dz-block-head">{head}<span className="dz-head-right">{toggle}</span></div>}
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {data.length > 1 && (
        <div className="seg range-seg" style={{ alignSelf: "flex-start" }}>
          {data.map((x, j) => (<button key={j} data-on={j === i} onClick={() => setI(j)}><LaunchpadLabel id={x.launchpads[0]} size={13} /></button>))}
        </div>
      )}
      <p className="section-note" style={{ margin: 0 }}>
        {`${significant ? "Yes" : "No"}. For ${who}${largest} (${d.pools.toLocaleString("en-US")} tokens), the share that ever had a real market changes by hour ${significant ? "more than chance would" : "only as much as chance would"} (${pText}).`}
        {d.byHour.minExpected < 5 ? " Some hours have few tokens, so the test is approximate." : ""}
        <Info text={info} />
      </p>
      {table ? (
        <div className="tbl-scroll"><table className="table" style={{ fontSize: 12.5 }}>
          <thead><tr><th>Hour (UTC)</th><th style={{ textAlign: "right" }}>Ever alive</th><th>Tokens alive</th><th>Tokens launched</th></tr></thead>
          <tbody>{d.hours.map((h) => (
            <tr key={h.hour} style={{ cursor: "default", opacity: h.n >= 30 ? 1 : 0.6 }}><td>{`${String(h.hour).padStart(2, "0")}:00`}</td><td style={{ textAlign: "right" }}>{h.n ? `${((h.k / h.n) * 100).toFixed(1)}%` : "–"}</td><td>{h.k.toLocaleString("en-US")}</td><td>{h.n.toLocaleString("en-US")}</td></tr>
          ))}</tbody>
        </table></div>
      ) : (
      <div className="lh-chart">
        <div className="lh-axis mono" aria-hidden style={{ height: H + 4 }}>
          {axis.ticks.map((v) => <span key={v} style={{ bottom: yPx(v) - 5 }}>{axis.label(v)}</span>)}
        </div>
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: 2, alignItems: "end", height: H + 4, borderBottom: "1px solid var(--line)", position: "relative" }} role="img" aria-label={`Share ever alive by launch hour, ${who}`}>
            {axis.ticks.slice(1).map((v) => <div key={v} aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: yPx(v), borderTop: "1px solid var(--grid)" }} />)}
            <div style={{ position: "absolute", left: 0, right: 0, bottom: yPx(total), borderTop: "1px dashed var(--muted)", zIndex: 1, pointerEvents: "none" }} aria-hidden>
              <span className="mono lh-avg">{`avg ${(total * 100).toFixed(1)}%`}</span>
            </div>
            {d.hours.map((h) => {
              const share = h.n ? h.k / h.n : 0;
              return (
                <Tooltip key={h.hour} text={<>{String(h.hour).padStart(2, "0")}:00 UTC · {h.n ? `${(share * 100).toFixed(1)}% ever alive (${h.k.toLocaleString("en-US")} of ${h.n.toLocaleString("en-US")})` : "no tokens"}{h.n && h.n < 30 ? " · few tokens" : ""}</>}>
                  <div tabIndex={0} style={{ width: "100%", height: Math.max(2, yPx(share)), background: "var(--acc)", borderRadius: "3px 3px 0 0", opacity: h.n >= 30 ? 0.9 : 0.35 }} />
                </Tooltip>
              );
            })}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: 2, marginTop: 6 }}>
            {d.hours.map((h) => (<span key={h.hour} className="mono" style={{ fontSize: 9.5, color: "var(--dim)", textAlign: "center" }}>{h.hour % 3 === 0 ? h.hour : ""}</span>))}
          </div>
        </div>
      </div>
      )}
      <span className="kpi-sub">Hour of launch in UTC. Dashed line: average {(total * 100).toFixed(1)}%. Faded bars: fewer than 30 tokens.</span>
    </div>
    </>
  );
}
