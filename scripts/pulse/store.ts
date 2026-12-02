import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Solana Pulse storage behind one small async interface, so the same jobs run locally on SQLite and in the cloud on
 * Postgres (Neon):
 *
 *   PULSE_DATABASE_URL unset          data/pulse.sqlite through Node's built-in node:sqlite (local, Task Scheduler)
 *   PULSE_DATABASE_URL=postgres://…   Postgres through `pg`, one connection (GitHub Actions → Neon)
 *   PULSE_DATABASE_URL=pglite:memory  Postgres in-process (@electric-sql/pglite), for testing the SQL dialect
 *
 * The variable is deliberately not DATABASE_URL, so a local .env cannot switch the local job to the cloud by accident.
 * SQL is written once with `?` placeholders (turned into $1, $2 … for Postgres) and kept to what both dialects share:
 * no julianday/strftime, no two-argument MIN, no INSERT OR REPLACE (ON CONFLICT … DO UPDATE instead), RETURNING for
 * new ids. Numbers come back as JS numbers in both (Postgres int8 and numeric are parsed).
 */

export type Params = unknown[];
export interface Store {
  readonly dialect: "sqlite" | "postgres";
  all<T = Record<string, any>>(sql: string, params?: Params): Promise<T[]>;
  get<T = Record<string, any>>(sql: string, params?: Params): Promise<T | undefined>;
  run(sql: string, params?: Params): Promise<{ changes: number }>;
  /** Several statements, no parameters (schema). */
  exec(sql: string): Promise<void>;
  /** Multi-row INSERT in chunks; `conflict` is e.g. "ON CONFLICT (address) DO NOTHING". Returns rows written. */
  insertMany(table: string, columns: string[], rows: unknown[][], conflict?: string): Promise<number>;
  tx<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const DATA_DIR = resolve(import.meta.dirname, "../../data");

/** `col = excluded.col` for every column not in the key: the DO UPDATE part of an upsert. */
export const updateAll = (columns: string[], key: string[]) =>
  `ON CONFLICT (${key.join(", ")}) DO UPDATE SET ${columns.filter((c) => !key.includes(c)).map((c) => `${c} = excluded.${c}`).join(", ")}`;

const toDollar = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

function chunked<T>(rows: T[], columns: number): T[][] {
  const size = Math.max(1, Math.floor(30_000 / Math.max(1, columns)));
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

const insertSql = (table: string, columns: string[], count: number, conflict: string) =>
  `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${Array.from({ length: count }, () => `(${columns.map(() => "?").join(", ")})`).join(", ")} ${conflict}`;

async function openSqlite(file: string): Promise<Store> {
  mkdirSync(DATA_DIR, { recursive: true });
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  const norm = (params: Params = []) => params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p === undefined ? null : p)) as any[];
  const store: Store = {
    dialect: "sqlite",
    async all(sql, params) {
      return db.prepare(sql).all(...norm(params)) as any[];
    },
    async get(sql, params) {
      return db.prepare(sql).get(...norm(params)) as any;
    },
    async run(sql, params) {
      return { changes: Number(db.prepare(sql).run(...norm(params)).changes) };
    },
    async exec(sql) {
      db.exec(sql);
    },
    async insertMany(table, columns, rows, conflict = "") {
      let written = 0;
      for (const chunk of chunked(rows, columns.length)) {
        written += Number(db.prepare(insertSql(table, columns, chunk.length, conflict)).run(...norm(chunk.flat())).changes);
      }
      return written;
    },
    async tx(fn) {
      db.exec("BEGIN");
      try {
        const result = await fn();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async close() {
      db.close();
    },
  };
  return store;
}

/** The common part of the two Postgres drivers: a `query(sql, params)` returning rows and a row count. */
function postgresStore(query: (sql: string, params: unknown[]) => Promise<{ rows: any[]; count: number }>, execRaw: (sql: string) => Promise<void>, close: () => Promise<void>): Store {
  const norm = (params: Params = []) => params.map((p) => (p === undefined ? null : p));
  const store: Store = {
    dialect: "postgres",
    async all(sql, params) {
      return (await query(toDollar(sql), norm(params))).rows;
    },
    async get(sql, params) {
      return (await query(toDollar(sql), norm(params))).rows[0];
    },
    async run(sql, params) {
      return { changes: (await query(toDollar(sql), norm(params))).count };
    },
    exec: execRaw,
    async insertMany(table, columns, rows, conflict = "") {
      let written = 0;
      for (const chunk of chunked(rows, columns.length)) written += (await query(toDollar(insertSql(table, columns, chunk.length, conflict)), norm(chunk.flat()))).count;
      return written;
    },
    async tx(fn) {
      await execRaw("BEGIN");
      try {
        const result = await fn();
        await execRaw("COMMIT");
        return result;
      } catch (error) {
        await execRaw("ROLLBACK");
        throw error;
      }
    },
    close,
  };
  return store;
}

async function openPostgres(url: string): Promise<Store> {
  const pg = (await import("pg")).default;
  pg.types.setTypeParser(20, (value: string) => Number(value)); // int8 (COUNT, SUM of integers)
  pg.types.setTypeParser(1700, (value: string) => Number(value)); // numeric (SUM, AVG)
  const client = new pg.Client({ connectionString: url, application_name: "solana-pulse" });
  await client.connect();
  return postgresStore(
    async (sql, params) => {
      const result = await client.query(sql, params);
      return { rows: result.rows, count: result.rowCount ?? 0 };
    },
    async (sql) => {
      await client.query(sql);
    },
    async () => client.end()
  );
}

async function openPglite(where: string): Promise<Store> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite(where === "memory" ? undefined : where, { parsers: { 20: (v: string) => Number(v), 1700: (v: string) => Number(v) } });
  return postgresStore(
    async (sql, params) => {
      const result = await db.query(sql, params);
      return { rows: result.rows as any[], count: result.affectedRows ?? 0 };
    },
    async (sql) => {
      await db.exec(sql);
    },
    async () => db.close()
  );
}

export async function openStore(url = process.env.PULSE_DATABASE_URL?.trim()): Promise<Store> {
  if (!url) return openSqlite(resolve(DATA_DIR, "pulse.sqlite"));
  if (url.startsWith("pglite:")) return openPglite(url.slice("pglite:".length));
  if (url.startsWith("sqlite:")) return openSqlite(url.slice("sqlite:".length));
  return openPostgres(url);
}
