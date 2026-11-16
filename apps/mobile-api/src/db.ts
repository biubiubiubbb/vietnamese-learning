import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

/**
 * 数据库路径解析（优先级）：
 * 1. process.env.DATA_DIR → path.resolve(DATA_DIR, 'app.db')
 * 2. 相对本文件定位到仓库内 apps/api/data/app.db（必须已存在才使用）
 * 3. 回退到工作目录下的 apps/api/data/app.db
 * 该服务与 apps/api 共用同一份 SQLite 文件，现有表只读，移动端专属表增量新建。
 */
function resolveDbPath(): string {
  if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR, 'app.db');
  const repoDb = fileURLToPath(new URL('../../api/data/app.db', import.meta.url));
  if (fs.existsSync(repoDb)) return repoDb;
  return path.resolve('apps/api/data/app.db');
}

export const DB_PATH = resolveDbPath();
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

type DbResult = { changes: number; lastInsertRowid: number | bigint };
type DbStatement = {
  run(...params: any[]): DbResult;
  get(...params: any[]): any;
  all(...params: any[]): any[];
};
type DbClient = {
  prepare(sql: string): DbStatement;
  exec(sql: string): void;
};

const rawDb = new DatabaseSync(DB_PATH);

/** node:sqlite 的入参/返回值类型过于严格，这里统一按动态类型封装。 */
export const db = rawDb as unknown as DbClient;

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS mobile_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER,
    last_login_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_users_username_nocase ON mobile_users (username COLLATE NOCASE);

  CREATE TABLE IF NOT EXISTS mobile_refresh_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES mobile_users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    device TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    replaced_by INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_mobile_refresh_tokens_user ON mobile_refresh_tokens (user_id);
  CREATE INDEX IF NOT EXISTS idx_mobile_refresh_tokens_hash ON mobile_refresh_tokens (token_hash);

  CREATE TABLE IF NOT EXISTS mobile_lesson_completion (
    user_id INTEGER NOT NULL REFERENCES mobile_users(id) ON DELETE CASCADE,
    lesson_id TEXT NOT NULL,
    completed_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, lesson_id)
  );

  CREATE TABLE IF NOT EXISTS mobile_lesson_scores (
    user_id INTEGER NOT NULL REFERENCES mobile_users(id) ON DELETE CASCADE,
    lesson_id TEXT NOT NULL,
    correct INTEGER NOT NULL,
    total INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, lesson_id)
  );

  CREATE TABLE IF NOT EXISTS mobile_cards (
    user_id INTEGER NOT NULL REFERENCES mobile_users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    item_id TEXT NOT NULL,
    box INTEGER NOT NULL,
    due_at INTEGER NOT NULL,
    graded_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, item_id)
  );
  CREATE INDEX IF NOT EXISTS idx_mobile_cards_user_due ON mobile_cards (user_id, kind, due_at);
`);

export function jsonParse<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined || value === '') return fallback;
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
}

export function now(): number {
  return Date.now();
}