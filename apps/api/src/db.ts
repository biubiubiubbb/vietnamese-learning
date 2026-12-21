import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbClient } from '@viet/shared/server/db';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// 容器部署（如 Railway）时通过 DATA_DIR 指向挂载的持久卷
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const ROOT_DIR = ROOT;
export const DATA_DIR_PATH = DATA_DIR;

/** 查询结果默认返回 unknown，读取后必须经 rows.ts 解析为目标行类型。 */
export const db = createDbClient(path.join(DATA_DIR, 'app.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    token TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS units (
    id TEXT PRIMARY KEY,
    level TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    deleted_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS lessons (
    id TEXT PRIMARY KEY,
    unit_id TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    title TEXT NOT NULL,
    goals TEXT NOT NULL DEFAULT '[]',
    vocab_ids TEXT NOT NULL DEFAULT '[]',
    grammar TEXT NOT NULL DEFAULT '[]',
    dialogues TEXT NOT NULL DEFAULT '[]',
    exercises TEXT NOT NULL DEFAULT '[]',
    deleted_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS vocab (
    id TEXT PRIMARY KEY,
    vi TEXT NOT NULL,
    zh TEXT NOT NULL,
    pos TEXT NOT NULL,
    han_viet TEXT,
    example_vi TEXT,
    example_zh TEXT,
    note TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    deleted_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS sentences (
    id TEXT PRIMARY KEY,
    lesson_id TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    vi TEXT NOT NULL,
    zh TEXT NOT NULL,
    tag TEXT NOT NULL,
    chunks TEXT NOT NULL DEFAULT '[]',
    note TEXT,
    exercises TEXT NOT NULL DEFAULT '[]',
    deleted_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS pronunciation (
    key TEXT PRIMARY KEY,
    payload TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audio_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    voice TEXT NOT NULL,
    data BLOB NOT NULL,
    mime TEXT NOT NULL DEFAULT 'audio/mpeg',
    source TEXT NOT NULL DEFAULT 'generated',
    status TEXT NOT NULL DEFAULT 'ready',
    enabled INTEGER NOT NULL DEFAULT 1,
    error TEXT,
    updated_at INTEGER NOT NULL,
    UNIQUE (text, voice)
  );

  CREATE TABLE IF NOT EXISTS config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS translate_cache (
    source_lang TEXT NOT NULL,
    target_lang TEXT NOT NULL,
    source_text TEXT NOT NULL,
    translated TEXT NOT NULL,
    provider TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (source_lang, target_lang, source_text)
  );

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

  CREATE TABLE IF NOT EXISTS user_sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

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

  CREATE INDEX IF NOT EXISTS idx_lessons_unit ON lessons (unit_id, sort_order);
  CREATE INDEX IF NOT EXISTS idx_sentences_lesson ON sentences (lesson_id, sort_order);
  CREATE INDEX IF NOT EXISTS idx_audio_status ON audio_assets (status, enabled);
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
  CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_refresh_tokens_user ON user_refresh_tokens (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_refresh_tokens_hash ON user_refresh_tokens (token_hash);
  CREATE INDEX IF NOT EXISTS idx_user_completions_user ON user_lesson_completions (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_scores_user ON user_scores (user_id);
  CREATE INDEX IF NOT EXISTS idx_user_cards_user ON user_cards (user_id, kind, due);
`);
