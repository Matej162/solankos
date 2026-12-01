import { cg } from "./cg.ts";
/** Does daily OHLCV reach before June 2026 with before_timestamp? (One call.) */
const POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const before = Math.floor(Date.parse("2026-06-01T00:00:00Z") / 1000);
const result = await cg(`/onchain/networks/solana/pools/${POOL}/ohlcv/day`, { limit: 1000, currency: "usd", before_timestamp: before }, "ohlcv-jup-day-before-june");
const list = ((result.body as { data?: { attributes?: { ohlcv_list?: number[][] } } }).data?.attributes?.ohlcv_list ?? []);
const iso = (t?: number) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : "-");
console.log(`ohlcv before 2026-06-01 → ${result.status} candles=${list.length} ${iso(list.at(-1)?.[0])} … ${iso(list[0]?.[0])} ${result.status !== 200 ? JSON.stringify(result.body).slice(0, 200) : ""}`);
