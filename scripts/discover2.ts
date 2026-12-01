import { callCount, cg } from "./cg.ts";

/** Step 1b: human-scale traders (tens to a few thousand trades, no label), on a fresh memecoin and on JUP. */
type Trader = { address: string; label: string | null; type: string | null; realized_pnl_usd: string | number; unrealized_pnl_usd: string | number | null; total_buy_count: number; total_sell_count: number; total_buy_usd: string | number };

for (const [name, token] of [["geeg (pump, 30 Nov)", "FFGYqqDdULAQfjg1uUm1usfE8fJSLyKnVBpqZsPGpump"], ["JUP", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"]] as const) {
  const result = await cg(`/onchain/networks/solana/tokens/${token}/top_traders`, { traders: 50, include_address_label: true }, `top-traders-${name.split(" ")[0].toLowerCase()}`);
  const traders = ((result.body as { data?: { attributes?: { traders?: Trader[] } } }).data?.attributes?.traders ?? []);
  console.log(`\n${name} top_traders → ${result.status}, ${traders.length}`);
  for (const trader of traders) {
    const trades = trader.total_buy_count + trader.total_sell_count;
    if (trader.label || trades < 4 || trades > 3000) continue;
    console.log(`  ${trader.address}  type=${trader.type ?? "-"} buys=${trader.total_buy_count} sells=${trader.total_sell_count} bought=${Math.round(Number(trader.total_buy_usd))} $ realized=${Math.round(Number(trader.realized_pnl_usd))} $`);
  }
}
console.log(`\ncalls: ${callCount()}`);
