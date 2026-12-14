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

/** Invisible direction and zero-width controls (U+200B–U+200F, U+202A–U+202E, U+2066–U+2069). A token named with a
 * right-to-left override flipped the text around it on the Weekly page (15 December 2026, final audit); they carry no
 * meaning in our numbers or names, so every cached payload is read without them. */
export const plainText = (s: string) => s.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "");

/** One precomputed payload from workspace_cache (scripts/pulse/cache.ts), or null. */
export async function cached<T>(key: string): Promise<(T & { computedAt: string }) | null> {
  const rows = await query<{ payload: string }>("SELECT payload FROM workspace_cache WHERE key = ?", [key]);
  return rows[0] ? (JSON.parse(plainText(rows[0].payload)) as T & { computedAt: string }) : null;
}

/* Token report (15 December 2026, Matej): the curves and results it reads change once a day, so each server instance
 * keeps them for MEMO_MS instead of reading Neon on every view (~0.3 MB for survival:<def>). A failed read is not kept. */
const MEMO_MS = 10 * 60_000;
const memo = new Map<string, { at: number; value: Promise<unknown> }>();
export function cachedMemo<T>(key: string): Promise<(T & { computedAt: string }) | null> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < MEMO_MS) return hit.value as Promise<(T & { computedAt: string }) | null>;
  const value = cached<T>(key);
  memo.set(key, { at: Date.now(), value });
  value.catch(() => memo.delete(key));
  return value;
}
