import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDbClient } from '@viet/shared/server/db';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts/migrate-accounts.mjs');

/** 造一个「合并前」的旧库：web 的 users（无 display_name）+ 五张 mobile_* 表。 */
function createLegacyDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-migrate-'));
  const dbPath = path.join(dir, 'app.db');
  const db = createDbClient(dbPath);
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'normal',
      created_at INTEGER NOT NULL,
      last_login_at INTEGER,
      last_study_at INTEGER,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER
    );
    CREATE UNIQUE INDEX idx_users_username_nocase ON users (username COLLATE NOCASE);
    CREATE TABLE user_sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE mobile_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      disabled INTEGER NOT NULL DEFAULT 0,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER,
      last_login_at INTEGER
    );
    CREATE TABLE mobile_refresh_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL,
      device TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      replaced_by INTEGER
    );
    CREATE TABLE mobile_lesson_completion (
      user_id INTEGER NOT NULL, lesson_id TEXT NOT NULL, completed_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, lesson_id)
    );
    CREATE TABLE mobile_lesson_scores (
      user_id INTEGER NOT NULL, lesson_id TEXT NOT NULL, correct INTEGER NOT NULL,
      total INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, lesson_id)
    );
    CREATE TABLE mobile_cards (
      user_id INTEGER NOT NULL, kind TEXT NOT NULL, item_id TEXT NOT NULL,
      box INTEGER NOT NULL, due_at INTEGER NOT NULL, graded_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, kind, item_id)
    );
  `);
  db.prepare(
    "INSERT INTO users (username, password_hash, status, created_at) VALUES ('webuser', 'scrypt$a$b', 'normal', 100)",
  ).run();
  db.prepare(
    `INSERT INTO mobile_users (username, password_hash, display_name, created_at, disabled, failed_attempts, last_login_at)
     VALUES ('mobileman', 'scrypt$c$d', '手机用户', 200, 0, 1, 210)`,
  ).run();
  db.prepare(
    `INSERT INTO mobile_users (username, password_hash, display_name, created_at, disabled)
     VALUES ('webuser', 'scrypt$e$f', '同名用户', 300, 1)`,
  ).run();
  db.prepare(
    `INSERT INTO mobile_refresh_tokens (user_id, token_hash, device, created_at, expires_at)
     VALUES (1, 'hash-1', 'phone', 200, 999999)`,
  ).run();
  db.prepare(
    "INSERT INTO mobile_lesson_completion (user_id, lesson_id, completed_at) VALUES (1, 'l1', 220)",
  ).run();
  db.prepare(
    "INSERT INTO mobile_lesson_scores (user_id, lesson_id, correct, total, updated_at) VALUES (1, 'l1', 3, 5, 230)",
  ).run();
  db.prepare(
    "INSERT INTO mobile_cards (user_id, kind, item_id, box, due_at, graded_at) VALUES (1, 'vocab', 'v1', 2, 240, 235)",
  ).run();
  db.close();
  return { dir, dbPath };
}

function runMigration(dbPath) {
  return spawnSync(process.execPath, [SCRIPT, '--db', dbPath], { cwd: ROOT, encoding: 'utf8' });
}

function tablesOf(dbPath) {
  const db = createDbClient(dbPath, { readOnly: true });
  try {
    return db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((row) => String(row.name));
  } finally {
    db.close();
  }
}

test('迁移把 mobile_* 数据搬进统一表并删除旧表，重复执行结果一致', () => {
  const { dir, dbPath } = createLegacyDb();
  try {
    const first = runMigration(dbPath);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    assert.match(first.stdout, /MIGRATE ACCOUNTS PASSED/);

    const db = createDbClient(dbPath, { readOnly: true });
    const users = db.prepare('SELECT id, username, display_name, status, failed_attempts FROM users ORDER BY id').all();
    assert.equal(users.length, 2, '同名账号应复用同一个 users 行');
    const mobile = users.find((row) => row.username === 'mobileman');
    assert.ok(mobile, '移动端账号应并入 users');
    assert.equal(mobile.display_name, '手机用户');
    assert.equal(mobile.status, 'normal');
    assert.equal(mobile.failed_attempts, 1);

    const tokens = db.prepare('SELECT user_id, token_hash FROM user_refresh_tokens').all();
    assert.equal(tokens.length, 1);
    assert.equal(Number(tokens[0].user_id), Number(mobile.id), 'refresh token 的 user_id 应指向合并后的账号');
    assert.equal(tokens[0].token_hash, 'hash-1');

    const completions = db.prepare('SELECT * FROM user_lesson_completions').all();
    assert.equal(completions.length, 1);
    assert.equal(completions[0].lesson_id, 'l1');
    assert.equal(Number(completions[0].user_id), Number(mobile.id));

    const scores = db.prepare('SELECT * FROM user_scores').all();
    assert.equal(scores.length, 1);
    assert.equal(Number(scores[0].correct), 3);
    assert.equal(Number(scores[0].total), 5);
    assert.equal(Number(scores[0].at), 230, 'updated_at 应迁移为 at');

    const cards = db.prepare('SELECT * FROM user_cards').all();
    assert.equal(cards.length, 1);
    assert.equal(cards[0].item_id, 'v1');
    assert.equal(Number(cards[0].box), 2);
    assert.equal(Number(cards[0].due), 240, 'due_at 应迁移为 due');
    db.close();

    const tables = tablesOf(dbPath);
    for (const old of [
      'mobile_users',
      'mobile_refresh_tokens',
      'mobile_lesson_completion',
      'mobile_lesson_scores',
      'mobile_cards',
    ]) {
      assert.ok(!tables.includes(old), `旧表 ${old} 应被删除`);
    }
    assert.ok(tables.includes('users'));
    assert.ok(tables.includes('user_refresh_tokens'));

    const second = runMigration(dbPath);
    assert.equal(second.status, 0, second.stderr + second.stdout);
    assert.match(second.stdout, /MIGRATE ACCOUNTS SKIPPED/);

    const check = createDbClient(dbPath, { readOnly: true });
    assert.equal(Number(check.prepare('SELECT COUNT(*) AS n FROM users').get().n), 2);
    assert.equal(Number(check.prepare('SELECT COUNT(*) AS n FROM user_refresh_tokens').get().n), 1);
    assert.equal(Number(check.prepare('SELECT COUNT(*) AS n FROM user_cards').get().n), 1);
    check.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('目标库不存在时报错并返回非 0', () => {
  const result = runMigration(path.join(os.tmpdir(), 'viet-migrate-missing', 'nope.db'));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /数据库文件不存在/);
});
