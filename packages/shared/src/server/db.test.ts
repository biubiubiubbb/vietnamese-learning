import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient, DEFAULT_BUSY_TIMEOUT_MS, now } from './db';

test('createDbClient 提供 exec/prepare 与 run/get/all，now 返回当前毫秒时间戳', () => {
  const db = createDbClient(':memory:');
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');

  const inserted = db.prepare('INSERT INTO t (name) VALUES (?)').run('a');
  assert.equal(inserted.changes, 1);
  assert.equal(Number(inserted.lastInsertRowid), 1);
  db.prepare('INSERT INTO t (name) VALUES (?)').run('b');

  const row = db.prepare('SELECT name FROM t WHERE id = ?').get(1) as { name: string } | undefined;
  assert.equal(row?.name, 'a');

  const rows = db.prepare('SELECT name FROM t ORDER BY id').all() as Array<{ name: string }>;
  assert.deepEqual(rows.map((item) => item.name), ['a', 'b']);

  const before = Date.now();
  const value = now();
  assert.ok(value >= before && value <= Date.now());
});

test('createDbClient 打开连接后带 busy_timeout 等待写锁', () => {
  const db = createDbClient(':memory:');
  const row = db.prepare('PRAGMA busy_timeout').get() as { timeout: number } | undefined;
  assert.equal(row?.timeout, DEFAULT_BUSY_TIMEOUT_MS);

  const custom = createDbClient(':memory:', { busyTimeoutMs: 1234 });
  const customRow = custom.prepare('PRAGMA busy_timeout').get() as { timeout: number } | undefined;
  assert.equal(customRow?.timeout, 1234);
});

test('写锁被别的进程持有时写入会等待 busy_timeout，而不是立刻抛 SQLITE_BUSY', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-db-lock-'));
  const dbPath = path.join(dir, 'app.db');
  const markerPath = path.join(dir, 'locked');
  try {
    const setup = createDbClient(dbPath);
    setup.exec('PRAGMA journal_mode = WAL;');
    setup.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');

    // 另一个进程先拿写锁并持有 800ms；它拿到锁后写标记文件，主进程据此确认锁已生效。
    const holder = spawn(process.execPath, [
      '--input-type=module',
      '-e',
      [
        "import fs from 'node:fs';",
        'const { createDbClient } = await import(process.argv[3]);',
        'const db = createDbClient(process.argv[1]);',
        "db.exec('BEGIN IMMEDIATE');",
        "db.prepare('INSERT INTO t (name) VALUES (?)').run('holder');",
        "fs.writeFileSync(process.argv[2], 'locked');",
        'setTimeout(() => { db.exec("COMMIT"); db.close(); }, 800);',
      ].join('\n'),
      dbPath,
      markerPath,
      new URL('./db.ts', import.meta.url).href,
    ]);
    const exited = new Promise<number>((resolve) => {
      holder.on('exit', (code) => resolve(code ?? 1));
    });

    while (!fs.existsSync(markerPath)) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    const client = createDbClient(dbPath);
    const started = Date.now();
    client.prepare('INSERT INTO t (name) VALUES (?)').run('waited');
    const elapsed = Date.now() - started;

    assert.ok(elapsed >= 300, `写入应阻塞等待写锁释放，实际只用了 ${elapsed}ms`);
    const rows = client.prepare('SELECT name FROM t ORDER BY id').all() as Array<{ name: string }>;
    assert.deepEqual(rows.map((item) => item.name), ['holder', 'waited']);
    client.close();
    assert.equal(await exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
