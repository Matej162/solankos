import { callCount, cg } from "./cg.ts";

/** Step 3b: is the start of trade history the wallet's or the API's? Trades in windows where transfers exist. */
const DEGEN = "Bapcdwy318WjUcQhUiZWgUksdZpRSWWWsXfvWKf31nH9";
const TRADER = "8wWW9nkfvyfAbcmS2iJPfuMMRiZhKkvoLntdHVDS5aSa";
type Attrs = { attributes: { block_timestamp: string } };
const summary = (body: unknown) => {
  const rows = ((body as { data?: Attrs[] }).data ?? []).map((row) => row.attributes.block_timestamp).sort();
  return `rows=${rows.length} ${rows[0] ?? ""} … ${rows.at(-1) ?? ""} more=${Boolean((body as { meta?: { next_cursor?: string } }).meta?.next_cursor)}`;
};
const run = async (label: string, path: string, from: string, to: string, name: string) => {
  const result = await cg(path, { from, to, per_page: 300 }, name);
  console.log(`${label} → ${result.status} ${result.ms} ms ${summary(result.body)}`);
};
await run("trader trades 2025-01-20..26 (300 transfers that week)", `/onchain/networks/solana/wallets/${TRADER}/trades`, "2025-01-20", "2025-01-27", "w1-trades-2025-01-wk4");
await run("degen trades 2026-04-01..15", `/onchain/networks/solana/wallets/${DEGEN}/trades`, "2026-04-01", "2026-04-15", "w3-trades-2026-04-a");
await run("degen transfers 2026-03", `/onchain/networks/solana/wallets/${DEGEN}/transfers`, "2026-03-01", "2026-03-30", "w3-transfers-2026-03");
console.log(`calls: ${callCount()}`);
