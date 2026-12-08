/**
 * Capture windows in absolute time (8 December 2026, Matej). Until then a run captured "the last 24 h" and was skipped
 * when the last capture had started less than 20 h before; GitHub delivering its schedule hours late then took the
 * day's capture, and Vercel's run at 18:17 UTC found nothing to do (6, 7 and 8 December). Now:
 *
 *   - every capture window is [from, to) in UTC, stored in the run's note ("span <from>/<to>") and on each pool
 *     (capture_window), so windows meet exactly: the megafilter takes decimal hours (checked 8 December 2026);
 *   - the main run (Vercel Cron, or by hand) always captures from the end of the covered time to now;
 *   - the scheduled fallback captures only when that end is more than FALLBACK_HOURS ago (Vercel's run failed);
 *   - holes since NEW_SCHEDULE_FROM (a catch-up deferred for the call budget, a day without any run) are captured as
 *     catch-up windows of up to 24 h, newest first, while the index still holds them (CATCHUP_DAYS).
 *
 * Pure functions: daily.ts reads the runs, these decide, compute.test.ts checks that windows neither overlap nor leave
 * holes.
 */
export const H = 3_600_000;
/** A main run this close to the last window's end captures nothing (no hole: the next run starts at that end). */
export const MIN_WINDOW_HOURS = 1;
/** A window of 24 h ± this is the regular daily one: Vercel's start moves by seconds to minutes from day to day. */
export const DAILY_TOLERANCE_HOURS = 1;
/** The scheduled fallback (21:13 UTC) captures only when the covered time ended longer ago than this. */
export const FALLBACK_HOURS = 26;
/** How far back a hole is still captured (older pools are leaving CoinGecko's index). */
export const CATCHUP_DAYS = 6;
/** Holes are looked for only from here on: the windows before the new schedule stay as they were captured. */
export const NEW_SCHEDULE_FROM = Date.parse("2026-12-08T07:00:00Z");

export type Span = { from: number; to: number };
export type Window = Span & { kind: "daily" | "catchup" };
export type CaptureRun = { job: string; started_at: string; note: string | null };

export const spanNote = (s: Span) => `span ${new Date(s.from).toISOString()}/${new Date(s.to).toISOString()}`;
export const spanText = (s: Span) => `${new Date(s.from).toISOString()}/${new Date(s.to).toISOString()}`;
export function parseSpan(text: string | null | undefined): Span | null {
  const m = /(\d{4}-\d\d-\d\dT[\d:.]+Z)\/(\d{4}-\d\d-\d\dT[\d:.]+Z)/.exec(text ?? "");
  return m ? { from: Date.parse(m[1]), to: Date.parse(m[2]) } : null;
}

/** The time a capture run covered: its "span" note; before 8 December 2026 the 24 h before a daily capture started, or
 * "window A-Bh" hours before a catch-up started. Null for a run that is not a capture (e.g. a dry run). */
export function runSpan(run: CaptureRun): Span | null {
  const exact = parseSpan(run.note);
  if (exact) return exact;
  const start = Date.parse(run.started_at);
  if (run.job === "capture" && !run.note) return { from: start - 24 * H, to: start };
  const m = /^window (\d+)-(\d+)h$/.exec(run.note ?? "");
  if (run.job === "capture-catchup" && m) return { from: start - Number(m[2]) * H, to: start - Number(m[1]) * H };
  return null;
}

/** Spans merged where they touch or overlap, in order. */
export function union(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].filter((x) => x.to > x.from).sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** The parts of [from, to) no span covers. */
export function holes(covered: Span[], from: number, to: number): Span[] {
  const out: Span[] = [];
  let at = from;
  for (const s of union(covered)) {
    if (s.to <= at) continue;
    if (s.from >= to) break;
    if (s.from > at) out.push({ from: at, to: Math.min(s.from, to) });
    at = Math.max(at, s.to);
  }
  if (at < to) out.push({ from: at, to });
  return out;
}

export type Plan = { skip: string | null; current: Window | null; catchups: Window[]; end: number | null; gapHours: number | null };

/**
 * What a run captures now. `covered`: every capture run's span. `fallback`: the scheduled fallback, not the main run.
 *   current   from the end of the covered time to now: under 23 h a catch-up window, 23–25 h the daily window, over
 *             25 h the daily window of the last 24 h (the rest is a hole); nothing under MIN_WINDOW_HOURS
 *   catchups  every hole since NEW_SCHEDULE_FROM (and at most CATCHUP_DAYS back) before the current window, cut into
 *             windows of at most 24 h, newest first
 */
export function planCapture(covered: Span[], now: number, fallback: boolean): Plan {
  const merged = union(covered.filter((s) => s.from < now));
  const end = merged.length ? Math.min(now, merged.at(-1)!.to) : null;
  const gap = end === null ? null : (now - end) / H;
  if (fallback && gap !== null && gap <= FALLBACK_HOURS) return { skip: `scheduled fallback: the covered time ended ${gap.toFixed(1)} h ago (captures from ${FALLBACK_HOURS} h)`, current: null, catchups: [], end, gapHours: gap };
  let current: Window | null;
  if (end === null || gap! > 24 + DAILY_TOLERANCE_HOURS) current = { kind: "daily", from: now - 24 * H, to: now };
  else if (gap! >= 24 - DAILY_TOLERANCE_HOURS) current = { kind: "daily", from: end, to: now };
  else if (gap! >= MIN_WINDOW_HOURS) current = { kind: "catchup", from: end, to: now };
  else current = null;
  /* holes before the current window; with none, the time since the end is not a hole (the next run takes it) */
  const until = current ? current.from : end ?? now;
  const since = Math.max(NEW_SCHEDULE_FROM, now - CATCHUP_DAYS * 24 * H);
  const catchups: Window[] = [];
  /* holes shorter than a minute are rounding, not missed launches */
  for (const hole of holes(merged, since, until).filter((x) => x.to - x.from >= 60_000).reverse()) {
    for (let to = hole.to; to > hole.from; to -= 24 * H) catchups.push({ kind: "catchup", from: Math.max(hole.from, to - 24 * H), to });
  }
  return { skip: null, current, catchups, end, gapHours: gap };
}
