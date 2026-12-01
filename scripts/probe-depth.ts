import { callCount, cg } from "./cg.ts";

/** Step 3: where trade and transfer history starts, and whether PnL pages. */
const DEGEN = "Bapcdwy318WjUcQhUiZWgUksdZpRSWWWsXfvWKf31nH9";
const TRADER = "8wWW9nkfvyfAbcmS2iJPfuMMRiZhKkvoLntdHVDS5aSa";

type Attrs = { attributes: { block_timestamp: string } };
const summary = (body: unknown) => {
  const rows = ((body as { data?: Attrs[] }).data ?? []).map((row) => row.attributes.block_timestamp).sort();
  return `rows=${rows.length} ${rows[0] ?? ""} … ${rows.at(-1) ?? ""}`;
};

for (const [from, to] of [["2026-02-01", "2026-02-28"], ["2026-03-01", "2026-03-30"], ["2026-04-01", "2026-04-30"], ["2026-05-01", "2026-05-30"]]) {
  const result = await cg(`/onchain/networks/solana/wallets/${DEGEN}/trades`, { from, to, per_page: 300 }, `w3-trades-${from.slice(0, 7)}`);
  console.log(`degen trades ${from.slice(0, 7)} → ${result.status} ${result.ms} ms ${summary(result.body)}`);
}
for (const [from, to] of [["2025-01-01", "2025-01-30"], ["2024-06-01", "2024-06-30"]]) {
  const result = await cg(`/onchain/networks/solana/wallets/${TRADER}/transfers`, { from, to, per_page: 300 }, `w1-transfers-${from.slice(0, 7)}`);
  console.log(`trader transfers ${from.slice(0, 7)} → ${result.status} ${result.ms} ms ${summary(result.body)}`);
}
const page2 = await cg(`/onchain/wallets/${DEGEN}/pnl`, { networks: "solana", per_page: 300, page: 2 }, "w3-pnl-page2");
const stats = ((page2.body as { data?: { attributes?: { token_stats?: unknown[] } } }).data?.attributes?.token_stats ?? []);
console.log(`degen pnl page 2 → ${page2.status} ${page2.ms} ms, ${stats.length} token rows`);
console.log(`calls: ${callCount()}`);
