import { resolve } from "node:path";
import { DATA_DIR, openDb, TABLES } from "./db.ts";

/**
 * One-off copy of the local SQLite file into Postgres (Neon), table by table in chunks, then a row count check.
 * Run once before the first cloud run; the target must be empty (it refuses otherwise, so a second run cannot
 * duplicate or overwrite cloud data).
 *
 *   PULSE_DATABASE_URL=postgres://… npx tsx scripts/pulse/migrate-to-postgres.ts [--from data/pulse.sqlite]
 *
 * The connection string is read from the environment and never printed.
 */
const args = process.argv.slice(2);
const from = args.includes("--from") ? resolve(args[args.indexOf("--from") + 1]) : resolve(DATA_DIR, "pulse.sqlite");
const target = process.env.PULSE_DATABASE_URL?.trim();
if (!target || target.startsWith("sqlite:")) throw new Error("PULSE_DATABASE_URL must point to Postgres (or pglite:<dir> for a test).");

const source = await openDb(`sqlite:${from}`);
const destination = await openDb(target);

for (const table of TABLES) {
  const existing = (await destination.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
  if (existing > 0) throw new Error(`target table ${table} already has ${existing} rows: refusing to copy into a non-empty database`);
}

const columnsOf = async (table: string) => (await source.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((column) => column.name);
let failed = false;
for (const table of TABLES) {
  const columns = await columnsOf(table);
  const rows = await source.all(`SELECT ${columns.join(", ")} FROM ${table}`);
  let copied = 0;
  await destination.tx(async () => {
    for (let i = 0; i < rows.length; i += 20_000) {
      copied += await destination.insertMany(table, columns, rows.slice(i, i + 20_000).map((row) => columns.map((column) => row[column])));
    }
  });
  const count = (await destination.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
  const ok = count === rows.length;
  if (!ok) failed = true;
  console.log(`${table.padEnd(18)} source ${String(rows.length).padStart(7)}  copied ${String(copied).padStart(7)}  target ${String(count).padStart(7)}  ${ok ? "ok" : "MISMATCH"}`);
}
/* runs.id was copied explicitly: move the identity past it so new runs do not collide. */
await destination.run("SELECT setval(pg_get_serial_sequence('runs', 'id'), COALESCE((SELECT MAX(id) FROM runs), 0) + 1, false)");
await source.close();
await destination.close();
if (failed) {
  console.log("row counts differ: check before the first cloud run");
  process.exitCode = 1;
} else console.log("all tables copied");
