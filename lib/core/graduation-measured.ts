/**
 * "The graduation second", measured once (Matej, 7 December 2026): every sampled pump.fun graduate's bonding curve and new
 * PumpSwap pool read apart (scripts/pulse/graduation-measure.ts). The result is a static table, lib/data/
 * graduation-measured.json; the capture is not changed. One summary for the card, the FAQ and the audit.
 *   lastMinute  the curve's end (high of its last traded minute) against the close of the traded minute before
 *   transition  the first PumpSwap price against the curve's end
 *   completed   the curve ended at its highest price, as a completed curve does; the rest are counted apart
 * A claim needs MIN_MEASURED completed graduates (the 30 of the other claims on the site).
 */
export const MIN_MEASURED = 30;
/** "close to the curve's last price": the first PumpSwap price within ±10% of it. */
export const CLOSE_BAND = 0.1;

export type MeasuredRow = {
  address: string; name: string | null; migratedPool: string; graduatedAt: string;
  missing?: string; completed?: boolean; lastMinute?: number; transition?: number | null;
};
export type Measured = { measuredAt: string; calls: number; graduates: number; rows: MeasuredRow[] };

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

export function summarizeMeasured(m: Measured) {
  const done = m.rows.filter((r) => r.completed && typeof r.lastMinute === "number");
  const tr = done.flatMap((r) => (typeof r.transition === "number" ? [r.transition] : []));
  const lm = median(done.map((r) => r.lastMinute!));
  const tm = median(tr);
  return {
    measuredOn: m.measuredAt.slice(0, 10),
    graduates: m.graduates,
    read: m.rows.filter((r) => typeof r.lastMinute === "number").length,
    completed: done.length,
    notCompleted: m.rows.filter((r) => r.completed === false).length,
    lastMinutePct: lm === null ? null : (lm - 1) * 100,
    doubled: done.filter((r) => r.lastMinute! >= 2).length,
    transitionN: tr.length,
    transitionPct: tm === null ? null : (tm - 1) * 100,
    closeK: tr.filter((x) => Math.abs(x - 1) <= CLOSE_BAND).length,
    enough: done.length >= MIN_MEASURED,
  };
}
export type MeasuredSummary = ReturnType<typeof summarizeMeasured>;

const signedPct = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v) >= 9.95 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}%`;
/** How often, in words, from a share k of n (Matej, 7 December 2026): "often" only from a third up. */
export const howOften = (k: number, n: number) => (k / n >= 1 / 3 ? "often" : k / n >= 0.1 ? "sometimes" : "rarely");
/** A median rise in the last minute below this (in %) is called modest. */
export const MODEST_PCT = 50;

/** The card's lead and the FAQ answer: the sentence follows the numbers (Matej, 7 December 2026). */
export function measuredLead(s: MeasuredSummary) {
  if (!s.enough) return `Too few completed pump.fun graduates measured yet (${s.completed}, a claim needs ${MIN_MEASURED}).`;
  const near = s.transitionN && s.closeK / s.transitionN >= 0.5;
  return `On pump.fun the price ${howOften(s.doubled, s.completed)} doubles in the last minute of the curve as buyers complete it (${s.doubled.toLocaleString("en-US")} of ${s.completed.toLocaleString("en-US")})${s.lastMinutePct! < MODEST_PCT ? `, but the typical rise in that minute is modest (median ${signedPct(s.lastMinutePct!)})` : `; median ${signedPct(s.lastMinutePct!)}`}. `
    + (near
      ? `The move to PumpSwap is usually close to the curve's last price (${s.closeK.toLocaleString("en-US")} of ${s.transitionN.toLocaleString("en-US")} within ten percent; median ${signedPct(s.transitionPct!)}).`
      : `The move to PumpSwap is often not close to the curve's last price (${s.closeK.toLocaleString("en-US")} of ${s.transitionN.toLocaleString("en-US")} within ten percent; median ${signedPct(s.transitionPct!)}).`);
}
/** The card's one sentence (12 December 2026): both answers of measuredLead, without the medians (those are in the "i"). */
export function measuredShort(s: MeasuredSummary) {
  if (!s.enough) return measuredLead(s);
  const near = s.transitionN && s.closeK / s.transitionN >= 0.5;
  return `On pump.fun the price ${howOften(s.doubled, s.completed)} doubles in the curve's last minute (${s.doubled.toLocaleString("en-US")} of ${s.completed.toLocaleString("en-US")}), and the first PumpSwap price is ${near ? "usually" : "often not"} close to the curve's last one (${s.closeK.toLocaleString("en-US")} of ${s.transitionN.toLocaleString("en-US")} within ten percent).`;
}
export { signedPct };
