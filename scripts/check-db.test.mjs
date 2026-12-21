import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';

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

function runCheck(dbPath, extraEnv = {}) {
  return spawnSync(process.execPath, [SCRIPT, dbPath], {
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
