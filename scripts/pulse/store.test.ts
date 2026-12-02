import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finishRun, openDb, startRun } from "./db.ts";
import { updateAll } from "./store.ts";

/**
 * The same writes and reads on both dialects (SQLite file and in-process Postgres), no API calls:
 *
 *   npx tsx scripts/pulse/store.test.ts
 */
const dir = mkdtempSync(join(tmpdir(), "pulse-store-"));
try {
  for (const url of [`sqlite:${join(dir, "test.sqlite")}`, "pglite:memory"]) {
    const db = await openDb(url);
    const columns = ["address", "day", "taken_at", "age_hours", "volume_h24", "missing"];
    const rows = Array.from({ length: 2_500 }, (_, i) => [`p${i}`, "2026-12-02", "t", i / 10, i * 1.5, 0]);
    assert.equal(await db.insertMany("snapshots", columns, rows, updateAll(columns, ["address", "day"])), 2_500);
    await db.insertMany("snapshots", columns, [["p1", "2026-12-02", "t2", 0.1, 99.25, 1]], updateAll(columns, ["address", "day"]));
    assert.deepEqual({ ...(await db.get("SELECT taken_at, volume_h24, missing FROM snapshots WHERE address = ? AND day = ?", ["p1", "2026-12-02"])) }, { taken_at: "t2", volume_h24: 99.25, missing: 1 });
    assert.equal((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM snapshots"))!.n, 2_500);
    const big = 1_403_849_648.339;
    await db.run("INSERT INTO etf_summary_days (date, cum_net_inflow, fetched_at) VALUES (?, ?, ?)", ["2026-11-30", big, "t"]);
    assert.equal((await db.get<{ v: number }>("SELECT cum_net_inflow AS v FROM etf_summary_days"))!.v, big, "double precision kept");
    const id = await startRun(db, "test");
    await finishRun(db, id, 3, "ok");
    assert.equal((await db.get<{ calls: number; note: string }>("SELECT calls, note FROM runs WHERE id = ?", [id]))!.note, "ok");
    await db.run("INSERT INTO usage (day, calls) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET calls = usage.calls + 1", ["d"]);
    await db.run("INSERT INTO usage (day, calls) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET calls = usage.calls + 1", ["d"]);
    assert.equal((await db.get<{ calls: number }>("SELECT calls FROM usage WHERE day = ?", ["d"]))!.calls, 2);
    await assert.rejects(db.tx(async () => {
      await db.run("DELETE FROM snapshots");
      throw new Error("rollback");
    }));
    assert.equal((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM snapshots"))!.n, 2_500, "rolled back");
    const sum = (await db.get<{ s: number }>("SELECT SUM(CASE WHEN missing = 0 THEN 1 ELSE 0 END) AS s FROM snapshots"))!.s;
    assert.equal(typeof sum, "number");
    await db.close();
    console.log(`${url.split(":")[0]}: ok`);
  }
} finally {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* Windows keeps the file locked after a failed assertion; the temp folder is left behind */
  }
}
