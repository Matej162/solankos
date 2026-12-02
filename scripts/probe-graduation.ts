import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { cg } from "./cg.ts";

/**
 * Is "graduated" (Token Info launchpad_details.completed) real for meteora-dbc and bags-fm? For a random sample of
 * tokens marked completed (and a few not completed, as control), compare Token Info with the state of the sampled
 * launch pool and of the pool it says the token migrated to: DEX, creation time, liquidity, 24h trades.
 *
 *   npx tsx scripts/probe-graduation.ts [per-launchpad sample, default 8]
 */
const N = Number(process.argv[2] ?? 8);
const db = new DatabaseSync(resolve(import.meta.dirname, "../data/pulse.sqlite"), { readOnly: true });

type Pick = { launchpad: string; address: string; token_address: string; name: string; created_at: string; curve_pct: number | null; curve_completed: number | null; migrated_pool: string | null };
const picks: Array<Pick & { group: string }> = [];
for (const launchpad of ["meteora-dbc", "bags-fm"]) {
  for (const [group, where, n] of [["completed", "curve_completed = 1", N], ["control", "curve_completed = 0", 3]] as const) {
    const rows = db.prepare(`SELECT launchpad, address, token_address, name, created_at, curve_pct, curve_completed, migrated_pool FROM pools
      WHERE launchpad = ? AND ${where} ORDER BY random() LIMIT ?`).all(launchpad, n) as Pick[];
    for (const row of rows) picks.push({ ...row, group });
  }
}

type Pool = { dex: string; created: string; reserve: number; tx24: number; vol24: number; name: string };
async function pools(addresses: string[]): Promise<Map<string, Pool>> {
  const out = new Map<string, Pool>();
  for (let i = 0; i < addresses.length; i += 30) {
    const chunk = addresses.slice(i, i + 30);
    const { body } = await cg(`/onchain/networks/solana/pools/multi/${chunk.join(",")}`, { include: "dex" });
    for (const pool of ((body as { data?: unknown[] }).data ?? []) as Array<{ attributes: Record<string, any>; relationships: Record<string, any> }>) {
      const a = pool.attributes;
      const tx = a.transactions?.h24 ?? {};
      out.set(a.address, {
        dex: pool.relationships?.dex?.data?.id ?? "?",
        created: a.pool_created_at,
        reserve: Number(a.reserve_in_usd ?? 0),
        tx24: Number(tx.buys ?? 0) + Number(tx.sells ?? 0),
        vol24: Number(a.volume_usd?.h24 ?? 0),
        name: a.name,
      });
    }
  }
  return out;
}

const info = new Map<string, Record<string, any>>();
for (const pick of picks) {
  const { body } = await cg(`/onchain/networks/solana/tokens/${pick.token_address}/info`);
  info.set(pick.token_address, (body as { data?: { attributes?: Record<string, any> } }).data?.attributes ?? {});
}
const state = await pools([...new Set(picks.flatMap((p) => [p.address, info.get(p.token_address)?.launchpad_details?.migrated_destination_pool_address].filter(Boolean) as string[]))]);

const hours = (from: string, to?: string | null) => (to ? ((Date.parse(to) - Date.parse(from)) / 3_600_000).toFixed(1) : "-");
const fmt = (p?: Pool) => (p ? `${p.dex} created ${p.created?.slice(5, 16)} liq ${Math.round(p.reserve)}$ tx24 ${p.tx24} vol24 ${Math.round(p.vol24)}$` : "not returned");
for (const pick of picks) {
  const launch = info.get(pick.token_address)?.launchpad_details ?? {};
  const migrated = launch.migrated_destination_pool_address as string | undefined;
  console.log(`\n[${pick.launchpad} ${pick.group}] ${pick.name} token ${pick.token_address.slice(0, 8)}…`);
  console.log(`  token info now: completed=${launch.completed} pct=${launch.graduation_percentage} completed_at=${launch.completed_at ?? "-"} (${hours(pick.created_at, launch.completed_at)} h after launch pool)`);
  console.log(`  launch pool  : ${fmt(state.get(pick.address))}`);
  if (migrated) console.log(`  migrated pool: ${fmt(state.get(migrated))} (${hours(pick.created_at, state.get(migrated)?.created)} h after launch pool)`);
}
