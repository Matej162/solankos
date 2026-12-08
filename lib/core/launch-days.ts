/**
 * Launches per UTC day from the cached capture windows (the "launches" payload of scripts/pulse/cache.ts). One rule for
 * Highlights' "Daily memecoin launches" and the Weekly report (7–8 December 2026, Matej):
 *
 * a window is dated by its middle (UTC) and normalised to 24 h (launches ÷ hours of the window × 24); windows whose
 * middles fall on the same date are merged (sum of launches ÷ sum of hours × 24). A late daily run (4 December's,
 * delivered at 01:00 UTC on the 5th) so sits on the day it mostly covers. A rebuilt window (backfill, undercounts older
 * days) is used only on a date no other window covers. A date without any window is an empty place on the axis.
 * Without stored bounds: the window's day and 24 h. The same normalisation per launchpad (byLaunchpad).
 */
export type LaunchWindowRow = { window: string; launches: number; sampled: number; from?: string; to?: string; byLaunchpad?: Record<string, { launches: number; sampled: number }> };
export type LaunchDay = { date: string; launches: number | null; kind: string; windows: Array<{ from: string; to: string }>; byLaunchpad: Record<string, number> };

const H = 3_600_000;

export function launchDays(windows: LaunchWindowRow[], range?: { from: string; to: string }): LaunchDay[] {
  const spans = windows.map((w) => {
    const [kind, day] = w.window.split("|");
    const from = w.from ? Date.parse(w.from) : Date.parse(`${day}T00:00:00Z`), to = w.to ? Date.parse(w.to) : from + 24 * H;
    return { kind, launches: w.launches, byLaunchpad: w.byLaunchpad ?? {}, from, to, hours: (to - from) / H, date: new Date((from + to) / 2).toISOString().slice(0, 10) };
  }).filter((w) => w.hours > 0);
  const byDate = new Map<string, typeof spans>();
  for (const w of spans.filter((x) => x.kind !== "backfill")) byDate.set(w.date, [...(byDate.get(w.date) ?? []), w]);
  for (const w of spans.filter((x) => x.kind === "backfill")) if (!byDate.has(w.date) || byDate.get(w.date)!.every((x) => x.kind === "backfill")) byDate.set(w.date, [...(byDate.get(w.date) ?? []), w]);
  const dates = [...byDate.keys()].sort();
  /* the dates shown: a given range [from, to) of UTC days, else the first to the last covered date */
  const first = range ? Date.parse(range.from.slice(0, 10)) : dates.length ? Date.parse(dates[0]) : NaN;
  const last = range ? Date.parse(range.to.slice(0, 10)) - 24 * H : dates.length ? Date.parse(dates.at(-1)!) : NaN;
  const out: LaunchDay[] = [];
  for (let t = first; Number.isFinite(t) && t <= last; t += 24 * H) {
    const date = new Date(t).toISOString().slice(0, 10), ws = byDate.get(date);
    if (!ws) { out.push({ date, launches: null, kind: "none", windows: [], byLaunchpad: {} }); continue; }
    const hours = ws.reduce((s, w) => s + w.hours, 0);
    const lps = [...new Set(ws.flatMap((w) => Object.keys(w.byLaunchpad)))];
    out.push({
      date, launches: Math.round((ws.reduce((s, w) => s + w.launches, 0) / hours) * 24),
      kind: ws.every((w) => w.kind === "backfill") ? "backfill" : "window",
      windows: ws.map((w) => ({ from: new Date(w.from).toISOString(), to: new Date(w.to).toISOString() })),
      byLaunchpad: Object.fromEntries(lps.map((lp) => [lp, Math.round((ws.reduce((s, w) => s + (w.byLaunchpad[lp]?.launches ?? 0), 0) / hours) * 24)])),
    });
  }
  return out;
}
