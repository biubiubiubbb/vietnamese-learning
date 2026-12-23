import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';
import { checkDatabase } from './check-db.mjs';
import { SCHEMA_SOURCES, extractExecSql } from './lib-db-schema.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts/check-db.mjs');

function createFixture(rows) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-check-db-'));
  const dbPath = path.join(dir, 'app.db');
  const db = createDbClient(dbPath);
  db.exec(`
    CREATE TABLE units (
      id TEXT PRIMARY KEY, level TEXT NOT NULL, sort_order INTEGER NOT NULL,
      title TEXT NOT NULL, subtitle TEXT NOT NULL, deleted_at INTEGER
    );
    CREATE TABLE vocab (
      id TEXT PRIMARY KEY, vi TEXT NOT NULL, zh TEXT NOT NULL, pos TEXT NOT NULL,
      han_viet TEXT, example_vi TEXT, example_zh TEXT, note TEXT,
      tags TEXT NOT NULL DEFAULT '[]', deleted_at INTEGER
    );
  `);
  for (const row of rows) {
    if (row.table === 'units') {
      db.prepare('INSERT INTO units (id, level, sort_order, title, subtitle, deleted_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(row.id, row.level, row.sort_order, row.title, row.subtitle, row.deleted_at ?? null);
    } else if (row.table === 'vocab') {
      db.prepare(
        'INSERT INTO vocab (id, vi, zh, pos, han_viet, example_vi, example_zh, note, tags, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(row.id, row.vi, row.zh, row.pos, null, null, null, null, row.tags ?? '[]', null);
    }
  }
  db.close();
  return { dir, dbPath };
}

function runCheck(dbPath, extraEnv = {}, extraArgs = []) {
  return spawnSync(process.execPath, [SCRIPT, dbPath, ...extraArgs], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('合法数据库返回 DB CHECK PASSED 且退出码 0', () => {
  const { dir, dbPath } = createFixture([
    { table: 'units', id: 'u1', level: 'A1', sort_order: 1, title: '单元一', subtitle: '' },
    { table: 'vocab', id: 'v1', vi: 'xin chào', zh: '你好', pos: 'phrase', tags: '["greeting"]' },
  ]);
  try {
    const result = runCheck(dbPath);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /表数量：2/);
    assert.match(result.stdout, /总行数：2，非法行：0/);
    assert.match(result.stdout, /DB CHECK PASSED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('非法行输出表名、主键、字段、实际值、期望并以退出码 1 结束', () => {
  const { dir, dbPath } = createFixture([
    { table: 'units', id: 'u-ok', level: 'A1', sort_order: 1, title: '正常', subtitle: '' },
    { table: 'units', id: 'u-bad', level: 'B9', sort_order: 2, title: '坏级别', subtitle: '' },
    { table: 'vocab', id: 'v-bad', vi: 'a', zh: 'b', pos: 'xyz', tags: '[]' },
    { table: 'vocab', id: 'v-bad2', vi: 'a', zh: 'b', pos: 'n', tags: 'not json' },
  ]);
  try {
    const result = runCheck(dbPath);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /DB CHECK FAILED（非法行 3 处）/);
    assert.match(result.stdout, /\[表\] units\s+\[主键\] u-bad\s+\[字段\] level\s+\[实际值\] "B9"\s+\[期望\] A1 \| A2/);
    assert.match(result.stdout, /\[表\] vocab\s+\[主键\] v-bad\s+\[字段\] pos\s+\[实际值\] "xyz"/);
    assert.match(result.stdout, /\[表\] vocab\s+\[主键\] v-bad2\s+\[字段\] tags\s+\[实际值\] 无法解析的 JSON\s+\[期望\] 合法 JSON/);
    assert.match(result.stdout, /units\s+行数\s+2\s+非法 1/);
    assert.match(result.stdout, /vocab\s+行数\s+2\s+非法 2/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('检查过程不改写数据库文件（含 --in-place 只读文件）', () => {
  const { dir, dbPath } = createFixture([
    { table: 'units', id: 'u1', level: 'A1', sort_order: 1, title: '单元', subtitle: '' },
  ]);
  try {
    const before = sha(dbPath);
    const copyRun = runCheck(dbPath);
    assert.equal(copyRun.status, 0, copyRun.stdout + copyRun.stderr);
    assert.match(copyRun.stdout, /临时副本/);
    assert.equal(sha(dbPath), before, '默认副本模式不应改写源库');

    fs.chmodSync(dbPath, 0o444);
    const inPlace = spawnSync(process.execPath, [SCRIPT, '--in-place', '--path', dbPath], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(inPlace.status, 0, inPlace.stderr + inPlace.stdout);
    assert.match(inPlace.stdout, /原库只读打开/);
    assert.equal(sha(dbPath), before, '--in-place 模式不应改写数据库');
  } finally {
    fs.chmodSync(dbPath, 0o644);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('缺列的旧库在 CLI 端到端报红（复现 users 缺 display_name 的事故），补列后通过', () => {
  // 真实事故：旧库 users 表没有 display_name，注册接口 500、登录全挂，
  // 但 users 表 0 行 → 旧版 `node scripts/check-db.mjs`「非法 0」直接 PASSED。
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-check-db-schema-'));
  const dbPath = path.join(dir, 'app.db');
  const db = createDbClient(dbPath);
  // 用真实 schema 建满 16 张表，再把 display_name 列删掉，模拟旧库。
  for (const rel of SCHEMA_SOURCES) db.exec(extractExecSql(ROOT, rel));
  db.exec(`CREATE TABLE users_backup AS SELECT id, username, password_hash, status, created_at,
    last_login_at, last_study_at, failed_attempts, locked_until FROM users;`);
  db.exec('DROP TABLE users;');
  db.exec('ALTER TABLE users_backup RENAME TO users;');
  db.prepare('INSERT INTO units (id, level, sort_order, title, subtitle, deleted_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('u1', 'A1', 1, '单元一', '', null);
  db.close();
  try {
    const before = runCheck(dbPath);
    assert.equal(before.status, 1, before.stdout + before.stderr);
    assert.match(before.stdout, /\[表\] users\s+\[列\] \(结构\)/);
    assert.match(before.stdout, /no such column: "?display_name"?/);
    assert.match(before.stdout, /DB CHECK FAILED（结构问题 1 处）/);
    assert.match(before.stdout, /migrate-accounts\.mjs/);
    assert.doesNotMatch(before.stdout, /DB CHECK PASSED/);

    // 补上 display_name 后同样的数据应当通过：结构是唯一的失败原因
    const fixed = createDbClient(dbPath);
    fixed.exec("ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
    fixed.close();
    const after = runCheck(dbPath);
    assert.equal(after.status, 0, after.stdout + after.stderr);
    assert.match(after.stdout, /DB CHECK PASSED/);
    assert.doesNotMatch(after.stdout, /缺少表/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('部分库（最小夹具）会列出缺少的表，但不会因此报红', () => {
  const { dir, dbPath } = createFixture([
    { table: 'units', id: 'u1', level: 'A1', sort_order: 1, title: '单元一', subtitle: '' },
  ]);
  try {
    const logs = [];
    const result = checkDatabase(dbPath, { log: (message) => logs.push(message) });
    const stdout = logs.join('\n');
    assert.equal(result.ok, true, stdout);
    assert.equal(result.missingTables.length, 14);
    assert.equal(result.missingTables.includes('users'), true);
    assert.equal(result.missingTables.includes('units'), false);
    assert.match(stdout, /缺少表 14 张/);
    assert.match(stdout, /DB CHECK PASSED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--skip-schema-check 关闭结构校验，只逐行扫', () => {
  const { dir, dbPath } = createFixture([
    { table: 'units', id: 'u1', level: 'A1', sort_order: 1, title: '单元', subtitle: '' },
  ]);
  try {
    const result = runCheck(dbPath, {}, ['--skip-schema-check']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /DB CHECK PASSED/);
    assert.doesNotMatch(result.stdout, /缺少表/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('源码 schema 新增列后，旧库（列已存在但缺新列）能被结构校验发现', () => {
  // 防回归：缺列检查只看「库里有这张表」，不做表结构全等比对
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-check-db-extra-col-'));
  const dbPath = path.join(dir, 'app.db');
  const db = createDbClient(dbPath);
  for (const rel of SCHEMA_SOURCES) db.exec(extractExecSql(ROOT, rel));
  db.exec('ALTER TABLE users ADD COLUMN legacy_note TEXT'); // 库里多出源码没有的列
  db.close();
  try {
    const result = runCheck(dbPath);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /DB CHECK PASSED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('数据库路径不存在时退出码 2 并给出原因；支持 VIET_DB_PATH 环境变量', () => {
  const missing = runCheck(path.join(os.tmpdir(), 'viet-not-exist-12345.db'));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /DB CHECK FAILED：数据库文件不存在/);

  const { dir, dbPath } = createFixture([
    { table: 'units', id: 'u1', level: 'A1', sort_order: 1, title: '单元', subtitle: '' },
  ]);
  try {
    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, VIET_DB_PATH: dbPath },
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /DB CHECK PASSED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
