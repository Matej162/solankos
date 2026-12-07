import { callCount, cg } from "../cg.ts";
import { BudgetExhausted, meter } from "./budget.ts";
import { finishRun, openDb, startRun } from "./db.ts";

/**
 * Logos for the sampled tokens the pages show (7 December 2026, Matej): tokens captured before Token Info's image_url
 * was stored (5 December) have no logo, so Highlights and Overview drew their initial. After cache.ts, this step reads
 * the tokens the highlights payloads name (longest-living, fastest death and their lists), and for those without a
 * logo reads Token Info once (one call per token, at most MAX_CALLS a day), stores image_url in pools.token_image and
 * puts it into the cached payloads, so the page shows it without a recompute. A token whose answer is CoinGecko's
 * "missing.png" keeps that address stored, so it is not asked again (the page still draws the initial).
 *
 *   npx tsx scripts/pulse/logos.ts
 */
const MAX_CALLS = 10;

type Pick = { address: string | null; image?: string | null };
const db = await openDb();
const left = await meter(db, 0);
const runId = await startRun(db, "logos");
let note = "";
try {
  const payloads = await db.all<{ key: string; payload: unknown }>("SELECT key, payload FROM workspace_cache WHERE key LIKE 'highlights:%'");
  const parsed = payloads.map((p) => ({ key: p.key, data: (typeof p.payload === "string" ? JSON.parse(p.payload) : p.payload) as Record<string, unknown> }));
  const picks = (d: Record<string, unknown>): Pick[] => [d.longest, d.fastestDeath, ...((d.longestList as unknown[]) ?? []), ...((d.fastestList as unknown[]) ?? [])].filter((x): x is Pick => !!x && typeof x === "object");
  const shown = [...new Set(parsed.flatMap((p) => picks(p.data)).filter((x) => x.address && !x.image).map((x) => x.address!))];
  /* only tokens with no stored logo (a stored missing.png counts as asked) */
  const stored = new Map<string, string | null>();
  for (const address of shown) {
    const row = await db.get<{ token_image: string | null }>("SELECT token_image FROM pools WHERE token_address = ? AND token_image IS NOT NULL LIMIT 1", [address]);
    if (row?.token_image) stored.set(address, row.token_image);
  }
  const due = shown.filter((a) => !stored.has(a)).slice(0, MAX_CALLS);
  for (const address of due) {
    const result = await cg(`/onchain/networks/solana/tokens/${address}/info`);
    if (result.status !== 200) continue;
    const url = (result.body as { data?: { attributes?: { image_url?: unknown } } }).data?.attributes?.image_url;
    if (typeof url !== "string" || !url) continue;
    await db.run("UPDATE pools SET token_image = ? WHERE token_address = ? AND token_image IS NULL", [url, address]);
    stored.set(address, url);
  }
  /* the cached payloads get the logo too (missing.png is passed on; the page draws the initial for it) */
  let patched = 0;
  for (const p of parsed) {
    let changed = false;
    for (const x of picks(p.data)) if (x.address && !x.image && stored.has(x.address)) { x.image = stored.get(x.address)!; changed = true; patched += 1; }
    if (changed) await db.run("UPDATE workspace_cache SET payload = ? WHERE key = ?", [JSON.stringify(p.data), p.key]);
  }
  note = `shown without logo=${shown.length} · read=${due.length} · patched=${patched}`;
} catch (error) {
  note = `stopped: ${(error as Error).message}`;
  if (!(error instanceof BudgetExhausted)) process.exitCode = 1;
}
await finishRun(db, runId, callCount(), note);
console.log(`logos: ${note} · calls ${callCount()} · left today ${left()}`);
await db.close();
