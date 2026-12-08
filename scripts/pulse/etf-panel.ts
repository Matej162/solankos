import { openDb, type Store } from "./db.ts";

/**
 * SOL ETF side panel: daily net flows and net assets, in total and per fund, from what etf.ts stored. Cumulative
 * inflows are not shown (per-fund sums disagree with SoSoValue's total by about 100 M$, see RESEARCH.md 9.6).
 *
 * A value SoSoValue has not really published is "not published" (value null), never 0. The rule (RESEARCH.md 9.7,
 * corrected 8 December 2026: SoSoValue's site shows a day on which every fund reports 0 as "Update completed" with
 * $0.00, and marks unpublished days "Not updated"; the API has no status field, and an unpublished day has no row or a
 * null value, so a published 0 is a real day without flows, not a gap):
 *
 *   duplicate  a non-zero value identical to the cent to the same fund's (or the total's) previous trading day:
 *              a copied day. Applies to flows and net assets separately. A copied fund flow also makes that day's
 *              total flow not published, since the total would contain it.
 *   missing    no row or a null value.
 *
 *   npx tsx scripts/pulse/etf-panel.ts      prints the panel's table
 */

export type Reason = "duplicate" | "missing";
export type Cell = { value: number | null; reason?: Reason };
export type PanelDay = {
  date: string;
  total: { flow: Cell; assets: Cell };
  funds: Record<string, { flow: Cell; assets: Cell }>;
};
/** Per fund, as SoSoValue gave it for its latest stored day (7 December 2026; stored by etf.ts, no extra call): shown in
 * the fund table only, never summed. value_traded in USD, volume in shares, prem_dsc a fraction (0.003 = +0.3%). */
export type FundInfo = { name: string; exchange: string; date: string | null; valueTraded: number | null; volume: number | null; premDsc: number | null };
export type Panel = { tickers: string[]; days: PanelDay[]; funds: Record<string, FundInfo> };

type FundRow = { ticker: string; date: string; net_inflow: number | null; net_assets: number | null };
type SummaryRow = { date: string; total_net_inflow: number | null; total_net_assets: number | null };

const sameCent = (a: number | null | undefined, b: number | null | undefined) =>
  a !== null && a !== undefined && b !== null && b !== undefined && a !== 0 && Math.round(a * 100) === Math.round(b * 100);

/** A value, unless missing or a copy of the previous trading day's. */
function cell(value: number | null | undefined, previous: number | null | undefined): Cell {
  if (value === null || value === undefined) return { value: null, reason: "missing" };
  if (sameCent(value, previous)) return { value: null, reason: "duplicate" };
  return { value };
}

/** The day's total from the funds, only when every fund has both values (else none: a partial sum is not a total). */
function fundSum(rows: Map<string, FundRow> | undefined, tickers: string[]): SummaryRow | undefined {
  if (!rows || !tickers.length || !tickers.every((t) => rows.get(t)?.net_inflow != null && rows.get(t)?.net_assets != null)) return undefined;
  const sum = (key: "net_inflow" | "net_assets") => tickers.reduce((s, t) => s + Number(rows.get(t)![key]), 0);
  return { date: "", total_net_inflow: Math.round(sum("net_inflow") * 100) / 100, total_net_assets: Math.round(sum("net_assets") * 100) / 100 };
}

export async function etfPanel(db: Store): Promise<Panel> {
  const tickers = (await db.all<{ ticker: string }>("SELECT ticker FROM etf_funds ORDER BY ticker")).map((row) => row.ticker);
  const fundRows = await db.all<FundRow>("SELECT ticker, date, net_inflow, net_assets FROM etf_fund_days");
  const summaryRows = await db.all<SummaryRow>("SELECT date, total_net_inflow, total_net_assets FROM etf_summary_days");

  const byDate = new Map<string, Map<string, FundRow>>();
  for (const row of fundRows) {
    if (!byDate.has(row.date)) byDate.set(row.date, new Map());
    byDate.get(row.date)!.set(row.ticker, row);
  }
  const summary = new Map(summaryRows.map((row) => [row.date, row]));
  const dates = [...new Set([...byDate.keys(), ...summary.keys()])].sort();

  const days: PanelDay[] = [];
  for (const [index, date] of dates.entries()) {
    const previousDate = dates[index - 1];
    const rows = byDate.get(date) ?? new Map<string, FundRow>();
    const previousRows = previousDate ? byDate.get(previousDate) : undefined;
    const funds: PanelDay["funds"] = {};
    for (const ticker of tickers) {
      const row = rows.get(ticker);
      const previous = previousRows?.get(ticker);
      funds[ticker] = {
        flow: cell(row?.net_inflow, previous?.net_inflow),
        assets: cell(row?.net_assets, previous?.net_assets),
      };
    }

    /* The total: SoSoValue's summary row; when the summary has no row for a day yet but every fund has one, the sum of the
     * funds (8 December 2026: on 8 Dec the summary lacked 7 Dec while all 9 funds had it; on every stored day with both,
     * the funds' sums equal the summary's flow and net assets to the cent) */
    const total = summary.get(date) ?? fundSum(rows, tickers);
    const previousTotal = previousDate ? summary.get(previousDate) ?? fundSum(byDate.get(previousDate), tickers) : undefined;
    let flow = cell(total?.total_net_inflow, previousTotal?.total_net_inflow);
    if (flow.value !== null && Object.values(funds).some((fund) => fund.flow.reason === "duplicate")) flow = { value: null, reason: "duplicate" };
    days.push({ date, total: { flow, assets: cell(total?.total_net_assets, previousTotal?.total_net_assets) }, funds });
  }
  /* the latest stored row of each fund, for the table (raw values, no rule applies: they are not summed or charted) */
  const info = await db.all<{ ticker: string; name: string; exchange: string }>("SELECT ticker, name, exchange FROM etf_funds");
  const extra = await db.all<{ ticker: string; date: string; value_traded: number | null; volume: number | null; prem_dsc: number | null }>("SELECT ticker, date, value_traded, volume, prem_dsc FROM etf_fund_days ORDER BY date");
  const latest = new Map<string, (typeof extra)[number]>();
  for (const row of extra) latest.set(row.ticker, row);
  const num = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const funds: Panel["funds"] = Object.fromEntries(tickers.map((t) => { const i = info.find((x) => x.ticker === t), l = latest.get(t); return [t, { name: i?.name ?? t, exchange: i?.exchange ?? "", date: l?.date ?? null, valueTraded: num(l?.value_traded), volume: num(l?.volume), premDsc: num(l?.prem_dsc) }]; }));
  return { tickers, days, funds };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/etf-panel.ts")) {
  const db = await openDb();
  const { tickers, days } = await etfPanel(db);
  await db.close();
  const show = (c: Cell) => (c.value === null ? `n/p:${c.reason}` : (c.value / 1e6).toFixed(2));
  console.log(`SOL ETF flows and net assets, M$ (n/p = not published)\n${"date".padEnd(11)}${"flow".padStart(14)}${"assets".padStart(10)}  ${tickers.map((t) => t.padStart(13)).join("")}`);
  for (const day of days) {
    console.log(`${day.date.padEnd(11)}${show(day.total.flow).padStart(14)}${show(day.total.assets).padStart(10)}  ${tickers.map((t) => show(day.funds[t].flow).padStart(13)).join("")}`);
  }
  const unpublished = days.flatMap((day) => [day.total.flow, ...Object.values(day.funds).flatMap((f) => [f.flow, f.assets])]).filter((c) => c.value === null);
  console.log(`\ndays: ${days.length}, not published: ${unpublished.length} values (${["duplicate", "missing"].map((r) => `${r} ${unpublished.filter((c) => c.reason === r).length}`).join(", ")})`);
}
