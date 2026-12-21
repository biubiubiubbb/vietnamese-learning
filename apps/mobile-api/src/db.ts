import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbClient } from '@viet/shared/server/db';

/**
 * 数据库路径解析（优先级）：
 * 1. process.env.DATA_DIR → path.resolve(DATA_DIR, 'app.db')
 * 2. 相对本文件定位到仓库内 apps/api/data/app.db（必须已存在才使用）
 * 3. 回退到工作目录下的 apps/api/data/app.db
 * 该服务与 apps/api 共用同一份 SQLite 文件与同一套账号/进度表（users、user_refresh_tokens、
 * user_lesson_completions、user_scores、user_cards）；建表语句与 apps/api/src/db.ts 保持一致且幂等。
 */
function resolveDbPath(): string {
  if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR, 'app.db');
  const repoDb = fileURLToPath(new URL('../../api/data/app.db', import.meta.url));
  if (fs.existsSync(repoDb)) return repoDb;
  return path.resolve('apps/api/data/app.db');
}

export const DB_PATH = resolveDbPath();
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

/** 查询结果默认返回 unknown，读取后必须经 rows.ts 解析为目标行类型。 */
export const db = createDbClient(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'normal',
    created_at INTEGER NOT NULL,
    last_login_at INTEGER,
    last_study_at INTEGER,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_nocase ON users (username COLLATE NOCASE);
  CREATE TABLE IF NOT EXISTS user_refresh_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    device TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    replaced_by INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_user_refresh_tokens_user ON user_refresh_tokens (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_refresh_tokens_hash ON user_refresh_tokens (token_hash);
  CREATE TABLE IF NOT EXISTS user_lesson_completions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id TEXT NOT NULL,
    completed_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, lesson_id)
  );
  CREATE TABLE IF NOT EXISTS user_scores (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id TEXT NOT NULL,
    correct INTEGER NOT NULL,
    total INTEGER NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (user_id, lesson_id)
  );
  CREATE TABLE IF NOT EXISTS user_cards (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    item_id TEXT NOT NULL,
    box INTEGER NOT NULL,
    due INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, item_id)
  );
  CREATE INDEX IF NOT EXISTS idx_user_completions_user ON user_lesson_completions (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_scores_user ON user_scores (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_cards_user ON user_cards (user_id, kind, due);
`);
