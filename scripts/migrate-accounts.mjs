#!/usr/bin/env node
/**
 * 账号体系合并迁移：把旧版 mobile_* 表的数据搬进统一的 users / user_* 表，并删除旧表。
 *
 * 幂等：第一次迁移旧表，第二次运行检测不到旧表就直接输出「无需迁移」退出 0。
 *
 * 用法：
 *   node scripts/migrate-accounts.mjs [--db <数据库路径>]
 *   VIET_DB_PATH=<路径> node scripts/migrate-accounts.mjs
 *   默认路径：apps/api/data/app.db
 *
 * 注意：脚本会写目标库。迁移真实库前请先复制一份副本，在副本上演练。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';
import { extractExecSql, SCHEMA_SOURCES } from './lib-db-schema.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OLD_TABLES = [
  'mobile_users',
  'mobile_refresh_tokens',
  'mobile_lesson_completion',
  'mobile_lesson_scores',
  'mobile_cards',
];

function resolveDbPath(argv) {
  const index = argv.indexOf('--db');
  if (index >= 0 && argv[index + 1]) return path.resolve(argv[index + 1]);
  if (process.env.VIET_DB_PATH) return path.resolve(process.env.VIET_DB_PATH);
  return path.join(ROOT, 'apps/api/data/app.db');
}

function tableNames(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => String(row.name));
}

function columnsOf(db, table) {
  return db
    .prepare(`PRAGMA table_info("${table.replace(/"/g, '""')}")`)
    .all()
    .map((row) => String(row.name));
}

function countOf(db, table) {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get();
  return Number(row?.n ?? 0);
}

/** 建统一表：直接复用两个 db.ts 的建表 SQL（唯一事实来源）。 */
function ensureUnifiedTables(db) {
  for (const rel of SCHEMA_SOURCES) {
    db.exec(extractExecSql(ROOT, rel));
  }
  // 旧库里的 users 表没有 display_name，补列（CREATE TABLE IF NOT EXISTS 不会改已有表）。
  if (!columnsOf(db, 'users').includes('display_name')) {
    db.exec("ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
    console.log('已为 users 表补上 display_name 列');
  }
}

/** mobile_users → users：同名账号复用既有 id，否则新建账号。 */
function migrateUsers(db) {
  const oldColumns = columnsOf(db, 'mobile_users');
  const rows = db.prepare('SELECT * FROM mobile_users ORDER BY id').all();
  const idMap = new Map();
  let created = 0;
  let reused = 0;
  for (const row of rows) {
    const oldId = Number(row.id);
    const username = String(row.username);
    const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
    if (existing) {
      idMap.set(oldId, Number(existing.id));
      reused += 1;
      continue;
    }
    const displayName = oldColumns.includes('display_name') ? String(row.display_name ?? '') : '';
    const status = oldColumns.includes('disabled') && Number(row.disabled) === 1 ? 'disabled' : 'normal';
    const result = db
      .prepare(
        `INSERT INTO users (username, password_hash, display_name, status, created_at, last_login_at, failed_attempts, locked_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        username,
        String(row.password_hash ?? ''),
        displayName || username,
        status,
        Number(row.created_at ?? 0),
        oldColumns.includes('last_login_at') ? (row.last_login_at ?? null) : null,
        oldColumns.includes('failed_attempts') ? Number(row.failed_attempts ?? 0) : 0,
        oldColumns.includes('locked_until') ? (row.locked_until ?? null) : null,
      );
    idMap.set(oldId, Number(result.lastInsertRowid));
    created += 1;
  }
  return { total: rows.length, created, reused, idMap };
}

/**
 * 把旧表逐行复制到统一表。
 * columnMap: [源列, 目标列]；conflict: 冲突目标列；freshness: 判断「较新」的目标时间列。
 */
function copyRows(db, options) {
  const { from, to, columnMap, conflict, freshness, idMap } = options;
  const sourceColumns = columnsOf(db, from);
  if (sourceColumns.length === 0) return 0;
  const rows = db.prepare(`SELECT * FROM ${from}`).all();
  const targetColumns = columnMap.map(([, target]) => target);
  const assignments = targetColumns
    .filter((column) => column !== freshness)
    .map((column) => `${column} = CASE WHEN excluded.${freshness} > ${freshness} THEN excluded.${column} ELSE ${column} END`)
    .join(', ');
  let copied = 0;
  for (const row of rows) {
    const values = columnMap.map(([source]) => {
      if (source === 'user_id') return idMap.get(Number(row[source])) ?? row[source];
      return row[source] ?? null;
    });
    db.prepare(
      `INSERT INTO ${to} (${targetColumns.join(', ')}) VALUES (${targetColumns.map(() => '?').join(', ')})
       ON CONFLICT(${conflict.join(', ')}) DO UPDATE SET ${assignments}, ${freshness} = MAX(${freshness}, excluded.${freshness})`,
    ).run(...values);
    copied += 1;
  }
  return copied;
}

function main() {
  const dbPath = resolveDbPath(process.argv.slice(2));
  if (!fs.existsSync(dbPath)) {
    console.error(`数据库文件不存在：${dbPath}`);
    process.exitCode = 1;
    return;
  }
  const db = createDbClient(dbPath);
  try {
    const tables = tableNames(db);
    const oldTables = OLD_TABLES.filter((table) => tables.includes(table));
    if (oldTables.length === 0) {
      console.log(`无需迁移：${dbPath} 中没有旧版 mobile_* 表`);
      console.log('MIGRATE ACCOUNTS SKIPPED');
      return;
    }
    console.log(`迁移目标：${dbPath}`);
    console.log(`发现的旧表：${oldTables.join('、')}`);

    ensureUnifiedTables(db);

    const { total, created, reused, idMap } = migrateUsers(db);
    console.log(`mobile_users → users：共 ${total} 行（新建账号 ${created} 个，复用同名账号 ${reused} 个）`);

    const remap = (rows) => rows.map((row) => ({ ...row, user_id: idMap.get(Number(row.user_id)) ?? row.user_id }));

    const tokens = remap(db.prepare('SELECT * FROM mobile_refresh_tokens').all());
    let copiedTokens = 0;
    for (const row of tokens) {
      db.prepare(
        `INSERT INTO user_refresh_tokens (user_id, token_hash, device, created_at, expires_at, revoked_at, replaced_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        Number(row.user_id),
        String(row.token_hash),
        row.device ?? null,
        Number(row.created_at ?? 0),
        Number(row.expires_at ?? 0),
        row.revoked_at ?? null,
        row.replaced_by ?? null,
      );
      copiedTokens += 1;
    }
    console.log(`mobile_refresh_tokens → user_refresh_tokens：复制 ${copiedTokens} 行`);

    const copiedCompletions = copyRows(db, {
      from: 'mobile_lesson_completion',
      to: 'user_lesson_completions',
      columnMap: [
        ['user_id', 'user_id'],
        ['lesson_id', 'lesson_id'],
        ['completed_at', 'completed_at'],
      ],
      conflict: ['user_id', 'lesson_id'],
      freshness: 'completed_at',
      idMap,
    });
    console.log(`mobile_lesson_completion → user_lesson_completions：复制 ${copiedCompletions} 行`);

    const copiedScores = copyRows(db, {
      from: 'mobile_lesson_scores',
      to: 'user_scores',
      columnMap: [
        ['user_id', 'user_id'],
        ['lesson_id', 'lesson_id'],
        ['correct', 'correct'],
        ['total', 'total'],
        ['updated_at', 'at'],
      ],
      conflict: ['user_id', 'lesson_id'],
      freshness: 'at',
      idMap,
    });
    console.log(`mobile_lesson_scores → user_scores：复制 ${copiedScores} 行`);

    const copiedCards = copyRows(db, {
      from: 'mobile_cards',
      to: 'user_cards',
      columnMap: [
        ['user_id', 'user_id'],
        ['kind', 'kind'],
        ['item_id', 'item_id'],
        ['box', 'box'],
        ['due_at', 'due'],
      ],
      conflict: ['user_id', 'kind', 'item_id'],
      freshness: 'due',
      idMap,
    });
    console.log(`mobile_cards → user_cards：复制 ${copiedCards} 行`);

    for (const table of oldTables) {
      db.exec(`DROP TABLE "${table}"`);
    }
    console.log(`已删除旧表：${oldTables.join('、')}`);

    console.log('迁移后各表行数：');
    for (const table of [
      'users',
      'user_sessions',
      'user_refresh_tokens',
      'user_lesson_completions',
      'user_scores',
      'user_cards',
    ]) {
      console.log(`  ${table}：${countOf(db, table)} 行`);
    }
    console.log('MIGRATE ACCOUNTS PASSED');
  } finally {
    db.close();
  }
}

main();
