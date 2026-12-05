/**
 * SQLite（Node 内置 node:sqlite）：打开、设置、WAL、版本迁移和事务。
 * 单进程、短事务；密码哈希和 JSON 编码都不在事务里做。
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** 每个迁移只追加不改；版本号写进 PRAGMA user_version */
const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username_normalized TEXT NOT NULL UNIQUE,
  username_display TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  remember INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE takeovers (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE TABLE saves (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL,
  server_revision INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  content_version TEXT NOT NULL,
  save_json TEXT,
  summary_json TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (user_id, character_id)
);
CREATE TABLE save_backups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL,
  server_revision INTEGER NOT NULL,
  reason TEXT NOT NULL,
  save_json TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX save_backups_owner ON save_backups(user_id, character_id, created_at);
CREATE TABLE save_requests (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  payload_hash TEXT NOT NULL,
  result_revision INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id, character_id, request_id)
);
CREATE INDEX save_requests_expiry ON save_requests(expires_at);
CREATE TABLE photos (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, character_id, sha256)
);
CREATE TABLE photo_refs (
  user_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  ref_kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  PRIMARY KEY (user_id, character_id, sha256, ref_kind, ref_id)
);
`,
  },
];

export interface Db {
  readonly raw: DatabaseSync;
  /** 当前迁移版本 */
  readonly version: number;
  /** 事务：最外层 BEGIN IMMEDIATE，嵌套时用 SAVEPOINT；抛错整体回滚 */
  tx<T>(fn: () => T): T;
  close(): void;
}

export function migrate(raw: DatabaseSync): number {
  let current = Number((raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    raw.exec('BEGIN');
    try {
      raw.exec(m.sql);
      raw.exec(`PRAGMA user_version = ${m.version}`);
      raw.exec('COMMIT');
    } catch (e) {
      try {
        raw.exec('ROLLBACK');
      } catch {
        /* 事务已经结束 */
      }
      throw e;
    }
    current = m.version;
  }
  return current;
}

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  // WAL：读写互不阻塞；外键约束；拿不到锁时最多等 5 秒
  if (file !== ':memory:') raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec('PRAGMA busy_timeout = 5000');
  const version = migrate(raw);
  let depth = 0;
  return {
    raw,
    version,
    tx<T>(fn: () => T): T {
      const savepoint = `sp_${depth}`;
      raw.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
      depth += 1;
      try {
        const result = fn();
        depth -= 1;
        raw.exec(depth === 0 ? 'COMMIT' : `RELEASE ${savepoint}`);
        return result;
      } catch (e) {
        depth -= 1;
        try {
          raw.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}`);
          if (depth > 0) raw.exec(`RELEASE ${savepoint}`);
        } catch {
          /* 事务已经结束 */
        }
        throw e;
      }
    },
    close(): void {
      raw.close();
    },
  };
}
