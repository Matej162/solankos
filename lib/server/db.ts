import { resolve } from "node:path";

/**
 * Read-only database access for the app (server only). In production PULSE_DATABASE_URL points to Neon (Postgres);
 * locally, without it, the app reads data/pulse.sqlite written by the daily jobs. SQL uses `?` placeholders.
 */
type Row = Record<string, unknown>;
type Reader = (sql: string, params: unknown[]) => Promise<Row[]>;

let reader: Promise<Reader> | null = null;

async function open(): Promise<Reader> {
  const url = process.env.PULSE_DATABASE_URL?.trim();
  if (url) {
    const pg = (await import("pg")).default;
    pg.types.setTypeParser(20, (v: string) => Number(v));
    pg.types.setTypeParser(1700, (v: string) => Number(v));
    const pool = new pg.Pool({ connectionString: url, max: 3, application_name: "solana-pulse-web" });
    return async (sql, params) => {
      let n = 0;
      return (await pool.query(sql.replace(/\?/g, () => `$${++n}`), params)).rows;
    };
  }
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(resolve(process.cwd(), "data/pulse.sqlite"), { readOnly: true });
  return async (sql, params) => db.prepare(sql).all(...(params as never[])) as Row[];
}

export async function query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  reader ??= open();
  return (await (await reader)(sql, params)) as T[];
}

/** One precomputed payload from workspace_cache (scripts/pulse/cache.ts), or null. */
export async function cached<T>(key: string): Promise<(T & { computedAt: string }) | null> {
  const rows = await query<{ payload: string }>("SELECT payload FROM workspace_cache WHERE key = ?", [key]);
  return rows[0] ? (JSON.parse(rows[0].payload) as T & { computedAt: string }) : null;
}
