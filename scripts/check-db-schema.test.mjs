import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkDbSchema, generateDbSchemaTypes } from './lib-db-schema.mjs';

const API_DB = [
  "import { createDbClient } from '@viet/shared/server/db';",
  "export const db = createDbClient('x');",
  'db.exec(`',
  '  CREATE TABLE IF NOT EXISTS units (',
  '    id TEXT PRIMARY KEY,',
  '    title TEXT NOT NULL,',
  '    deleted_at INTEGER',
  '  );',
  '`);',
].join('\n');

const MOBILE_DB = [
  "import { createDbClient } from '@viet/shared/server/db';",
  "export const db = createDbClient('x');",
  'db.exec(`',
  '  CREATE TABLE IF NOT EXISTS mobile_cards (',
  '    user_id INTEGER NOT NULL,',
  '    item_id TEXT NOT NULL,',
  '    box INTEGER NOT NULL,',
  '    PRIMARY KEY (user_id, item_id)',
  '  );',
  '`);',
].join('\n');

function withRepo({ apiDb = API_DB, mobileDb = MOBILE_DB, schemaText = null }, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-db-schema-'));
  try {
    for (const [rel, content] of [
      ['apps/api/src/db.ts', apiDb],
      ['apps/mobile-api/src/db.ts', mobileDb],
    ]) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }
    if (schemaText !== null) {
      const full = path.join(dir, 'packages/shared/src/server/db-schema.ts');
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, schemaText);
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('生成类型包含 api 与 mobile-api 全部表，列名与类型来自 schema 且连续生成一致', () => {
  withRepo({}, (dir) => {
    const first = generateDbSchemaTypes(dir);
    const second = generateDbSchemaTypes(dir);
    assert.equal(first, second, '生成器必须幂等');
    assert.match(first, /export interface UnitsRow \{/);
    assert.match(first, /  id: string;/);
    assert.match(first, /  title: string;/);
    assert.match(first, /  deleted_at: number \| null;/);
    assert.match(first, /export interface MobileCardsRow \{/);
    assert.match(first, /  user_id: number;/);
    assert.match(first, /  units: UnitsRow;/);
    assert.match(first, /  mobile_cards: MobileCardsRow;/);
  });
});

test('类型文件与 schema 一致时检查通过', () => {
  withRepo({ schemaText: '' }, (dir) => {
    const expected = generateDbSchemaTypes(dir);
    withRepo({ schemaText: expected }, (inner) => {
      const report = checkDbSchema(inner);
      assert.equal(report.ok, true, report.message);
    });
  });
});

test('schema 新增列但类型文件没重新生成时检查报红并给出生成命令', () => {
  withRepo({ schemaText: '' }, (dir) => {
    const stale = generateDbSchemaTypes(dir);
    const changedApiDb = API_DB.replace(
      '    deleted_at INTEGER\n',
      '    deleted_at INTEGER,\n    sort_order INTEGER NOT NULL\n',
    );
    withRepo({ apiDb: changedApiDb, schemaText: stale }, (inner) => {
      const report = checkDbSchema(inner);
      assert.equal(report.ok, false);
      assert.match(report.message, /db-schema\.ts/);
      assert.match(report.message, /node scripts\/gen-db-types\.mjs/);
    });
  });
});

test('类型文件缺失时检查报红', () => {
  withRepo({ schemaText: null }, (dir) => {
    const report = checkDbSchema(dir);
    assert.equal(report.ok, false);
    assert.match(report.message, /node scripts\/gen-db-types\.mjs/);
  });
});
