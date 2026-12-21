import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';
import {
  countOf,
  oneOf,
  parseJson,
  parseJsonArray,
  parseLessonRow,
  parseStringArray,
  parseUnitRow,
  parseVocabRow,
} from '../src/rows.ts';

const API_DIR = path.resolve(import.meta.dirname, '..');

const VALID_UNIT = {
  id: 'u1',
  level: 'A1',
  sort_order: 1,
  title: '单元',
  subtitle: '副标题',
  deleted_at: null,
};

test('parseUnitRow 接受合法行', () => {
  const row = parseUnitRow(VALID_UNIT);
  assert.equal(row.id, 'u1');
  assert.equal(row.level, 'A1');
  assert.equal(row.deleted_at, null);
});

test('parseUnitRow 对缺失字段或错误类型直接抛错', () => {
  assert.throws(() => parseUnitRow({ ...VALID_UNIT, title: undefined }), /fields|字段 title/);
  assert.throws(() => parseUnitRow({ ...VALID_UNIT, sort_order: '1' }), /sort_order/);
  assert.throws(() => parseUnitRow(null), /期望数据库行对象/);
  assert.throws(() => parseUnitRow([VALID_UNIT]), /期望数据库行对象/);
});

test('parseLessonRow 与 parseVocabRow 校验字符串与可空列', () => {
  const lesson = parseLessonRow({
    id: 'l1',
    unit_id: 'u1',
    sort_order: 0,
    title: '课',
    goals: '[]',
    vocab_ids: '[]',
    grammar: '[]',
    dialogues: '[]',
    exercises: '[]',
    deleted_at: null,
  });
  assert.equal(lesson.unit_id, 'u1');

  const vocab = parseVocabRow({
    id: 'v1',
    vi: 'xin chào',
    zh: '你好',
    pos: 'phrase',
    han_viet: null,
    example_vi: null,
    example_zh: null,
    note: null,
    tags: '[]',
    deleted_at: null,
  });
  assert.equal(vocab.han_viet, null);
  assert.throws(
    () => parseVocabRow({ id: 'v1', vi: 'a', zh: 'b' }),
    /pos|tags/,
  );
});

test('JSON 字段严格解析：损坏的 JSON 或非数组直接抛错', () => {
  assert.deepEqual(parseJsonArray('["a","b"]', 'ctx'), ['a', 'b']);
  assert.throws(() => parseJsonArray('{bad json', 'lessons.goals'), /JSON 解析失败/);
  assert.throws(() => parseJsonArray('{"a":1}', 'lessons.goals'), /期望 JSON 数组/);
  assert.deepEqual(parseJson('[1,2]', 'config.x'), [1, 2]);
  assert.deepEqual(parseJson('{"ok":true}', 'config.x'), { ok: true });
  assert.throws(() => parseJson([1, 2], 'config.x'), /期望 JSON 字符串/);
  assert.throws(() => parseStringArray('[1,2]', 'ctx'), /期望字符串数组/);
  assert.throws(() => parseStringArray(null, 'ctx'), /期望 JSON 字符串/);
});

test('枚举与计数解析拒绝非法取值', () => {
  assert.equal(oneOf('A1', ['A1', 'A2'], 'ctx'), 'A1');
  assert.throws(() => oneOf('B1', ['A1', 'A2'], 'units.level'), /非法取值 "B1"/);
  assert.equal(countOf({ n: 3 }, 'count'), 3);
  assert.throws(() => countOf({ n: '3' }, 'count'), /字段 n 应为 number/);
  assert.throws(() => countOf(undefined, 'count'), /期望数据库行对象/);
});

test('非法数据库行在接口层返回 500，而不是静默返回错误数据', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-api-rows-'));
  const port = 8900 + Math.floor(Math.random() * 300);
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: API_DIR,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), ADMIN_PASSWORD: 'testpass123', TRUST_PROXY: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  try {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`服务提前退出：${output}`);
      try {
        const res = await fetch(`${base}/api/config`);
        if (res.ok) break;
      } catch {
        // 尚未就绪
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    const ok = await fetch(`${base}/api/content`);
    assert.equal(ok.status, 200);

    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'testpass123' }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
    const adminHeaders = { 'Content-Type': 'application/json', Cookie: cookie };
    const badSentence = await fetch(`${base}/api/admin/sentences`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        id: 'bad-tag-sentence',
        lessonId: 'l1-1',
        vi: 'Xin chào',
        zh: '你好',
        tag: 'greeting',
        chunks: [],
        exercises: [],
      }),
    });
    assert.equal(badSentence.status, 400, '非法 tag 应在写入边界被拒绝');
    const badUnit = await fetch(`${base}/api/admin/units`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ id: 'bad-level-unit', level: 'B9', order: 1, title: '坏级别', subtitle: '' }),
    });
    assert.equal(badUnit.status, 400, '非法 level 应在写入边界被拒绝');

    const db = createDbClient(path.join(dataDir, 'app.db'));
    db.prepare("UPDATE units SET level = 'B9' WHERE id = (SELECT id FROM units LIMIT 1)").run();
    db.close();

    const broken = await fetch(`${base}/api/content`);
    assert.equal(broken.status, 500);
    const body = await broken.json();
    assert.match(String(body.error), /level|非法取值/);
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
