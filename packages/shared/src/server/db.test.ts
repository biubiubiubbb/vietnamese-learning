import assert from 'node:assert/strict';
import test from 'node:test';
import { createDbClient, now } from './db';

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
