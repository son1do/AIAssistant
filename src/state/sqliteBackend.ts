import fs from "node:fs";
import path from "node:path";
import { STATE_FILE_PATH } from "./persistence.js";
import type { PersistedState } from "./types.js";

export interface SqliteBackendStatus {
  available: boolean;
  enabled: boolean;
  dbPath: string;
  exists: boolean;
  sizeKb: number;
  sliceCount: number;
  lastSavedAt: number | null;
  error?: string;
}

interface SqliteStatementLike {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Array<Record<string, unknown>>;
}

interface DatabaseSyncLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

type SqliteModuleLike = {
  DatabaseSync: new (location: string) => DatabaseSyncLike;
};

let cachedSqliteMod: SqliteModuleLike | null | undefined;

async function loadNodeSqlite(): Promise<SqliteModuleLike | null> {
  if (cachedSqliteMod !== undefined) return cachedSqliteMod;
  try {
    const mod = (await import("node:sqlite")) as unknown as SqliteModuleLike;
    cachedSqliteMod = typeof mod?.DatabaseSync === "function" ? mod : null;
  } catch {
    cachedSqliteMod = null;
  }
  return cachedSqliteMod;
}

export function getSqliteDbPath(): string {
  return path.join(path.dirname(STATE_FILE_PATH), "state.db");
}

export function isSqliteBackendEnabled(): boolean {
  return (
    process.env.STATE_STORAGE_BACKEND?.trim().toLowerCase() === "sqlite"
  );
}

function initSchema(db: DatabaseSyncLike): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS kv_slices (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

export async function saveStateToSqlite(
  state: PersistedState,
  dbPath = getSqliteDbPath(),
): Promise<{ sliceCount: number; sizeKb: number; savedAt: number }> {
  const mod = await loadNodeSqlite();
  if (!mod) {
    throw new Error("この Node.js ランタイムでは node:sqlite を利用できません");
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new mod.DatabaseSync(dbPath);
  const now = Date.now();
  try {
    initSchema(db);
    const entries = Object.entries(state).filter(([, v]) => v !== undefined);
    const upsertSlice = db.prepare(
      "INSERT INTO kv_slices (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
    );
    const upsertMeta = db.prepare(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    );
    db.exec("BEGIN");
    try {
      for (const [k, v] of entries) {
        upsertSlice.run(k, JSON.stringify(v), now);
      }
      upsertMeta.run("schema_version", "1");
      upsertMeta.run("last_saved_at", String(now));
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    const stat = fs.statSync(dbPath);
    return {
      sliceCount: entries.length,
      sizeKb: Math.max(1, Math.round((stat.size / 1024) * 10) / 10),
      savedAt: now,
    };
  } finally {
    db.close();
  }
}

export async function loadStateFromSqlite(
  dbPath = getSqliteDbPath(),
): Promise<PersistedState | null> {
  if (!fs.existsSync(dbPath)) return null;
  const mod = await loadNodeSqlite();
  if (!mod) return null;
  const db = new mod.DatabaseSync(dbPath);
  try {
    initSchema(db);
    const rows = db
      .prepare("SELECT key, value_json FROM kv_slices")
      .all() as Array<{ key: string; value_json: string }>;
    if (rows.length === 0) return null;
    const out: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value_json);
      } catch {
        // skip corrupted row
      }
    }
    return out as PersistedState;
  } finally {
    db.close();
  }
}

export async function migrateJsonStateToSqlite(
  jsonPath = STATE_FILE_PATH,
  dbPath = getSqliteDbPath(),
): Promise<{ sliceCount: number; sizeKb: number; savedAt: number }> {
  let parsed: PersistedState = {};
  if (fs.existsSync(jsonPath)) {
    parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as PersistedState;
  }
  return saveStateToSqlite(parsed, dbPath);
}

export async function getSqliteBackendStatus(
  dbPath = getSqliteDbPath(),
): Promise<SqliteBackendStatus> {
  const mod = await loadNodeSqlite();
  const base: SqliteBackendStatus = {
    available: Boolean(mod),
    enabled: isSqliteBackendEnabled(),
    dbPath,
    exists: fs.existsSync(dbPath),
    sizeKb: 0,
    sliceCount: 0,
    lastSavedAt: null,
  };
  if (!mod || !base.exists) return base;
  try {
    const stat = fs.statSync(dbPath);
    base.sizeKb = Math.max(1, Math.round((stat.size / 1024) * 10) / 10);
    const db = new mod.DatabaseSync(dbPath);
    try {
      initSchema(db);
      const cnt = db.prepare("SELECT COUNT(*) AS c FROM kv_slices").get();
      base.sliceCount = Number(cnt?.c ?? 0);
      const meta = db
        .prepare("SELECT value FROM meta WHERE key = 'last_saved_at'")
        .get();
      if (meta?.value) {
        const ts = Number(meta.value);
        if (Number.isFinite(ts)) base.lastSavedAt = ts;
      }
    } finally {
      db.close();
    }
  } catch (err) {
    base.error = err instanceof Error ? err.message : String(err);
  }
  return base;
}
