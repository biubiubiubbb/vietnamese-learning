import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';
import {
  oneOf,
  parseJsonArray,
  parseCardRow,
  parseUserRow,
  parsePronunciationRow,
  parseUnitRow,
  parseVocabRow,
} from '../src/rows.ts';

const APP_DIR = path.resolve(import.meta.dirname, '..');

/** 向系统要一个临时空闲端口（监听 0 端口后立刻关闭），避免随机端口撞车导致偶发超时。 */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

const VALID_USER = {
  id: 1,
  username: 'learner',
  password_hash: 'scrypt$salt$hash',
  display_name: '学习者',
  status: 'normal',
  created_at: 1,
  failed_attempts: 0,
  locked_until: null,
  last_login_at: null,
};

test('parseUserRow 接受合法行，拒绝缺字段或类型不符的行', () => {
  assert.equal(parseUserRow(VALID_USER).username, 'learner');
  assert.throws(() => parseUserRow({ ...VALID_USER, id: '1' }), /字段 id 应为 number/);
  assert.throws(() => parseUserRow({ ...VALID_USER, display_name: null }), /字段 display_name/);
  assert.throws(() => parseUserRow({ ...VALID_USER, status: 'weird' }), /非法取值/);
  assert.throws(() => parseUserRow('oops'), /期望数据库行对象/);
});

test('parseCardRow 与 parseUnitRow 校验字段类型', () => {
  const card = parseCardRow({ kind: 'vocab', item_id: 'v1', box: 2, due: 10 });
  assert.equal(card.box, 2);
  assert.throws(() => parseCardRow({ kind: 'vocab', item_id: 'v1', box: '2', due: 10 }), /box/);
  assert.throws(() => parseCardRow({ kind: 'vocab', item_id: 'v1', box: 9, due: 10 }), /复习盒编号越界/);
  const unit = parseUnitRow({ id: 'u1', level: 'A1', sort_order: 1, title: 't', subtitle: 's', deleted_at: null });
  assert.equal(unit.id, 'u1');
  assert.throws(() => parseUnitRow({ id: 'u1', level: 'A1', sort_order: 1, subtitle: 's', deleted_at: null }), /title/);
});

test('内容 JSON 字段严格解析，损坏数据直接抛错', () => {
  const vocab = parseVocabRow({
    id: 'v1',
    vi: 'a',
    zh: 'b',
    pos: 'n',
    han_viet: null,
    example_vi: null,
    example_zh: null,
    note: null,
    tags: '[]',
    deleted_at: null,
  });
  assert.equal(vocab.pos, 'n');
  assert.throws(() => parseJsonArray('not json', 'lessons.grammar'), /JSON 解析失败/);
  assert.throws(() => parseJsonArray('{}', 'lessons.grammar'), /期望 JSON 数组/);
  assert.equal(parsePronunciationRow({ key: 'tones', payload: '[]' }).key, 'tones');
  assert.throws(() => parsePronunciationRow({ key: 'tones' }), /payload/);
  assert.throws(() => oneOf('B9', ['A1', 'A2'], 'units.level'), /非法取值 "B9"/);
});

test('非法数据库行在接口层返回 500，而不是静默返回错误数据', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-mobile-rows-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(port),
      JWT_SECRET: 'rows-test-secret',
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  try {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`服务提前退出：${output}`);
      try {
        const res = await fetch(`${base}/api/v1/auth/login`);
        if (res.status < 500) break;
      } catch {
        // 尚未就绪
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const register = await fetch(`${base}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rowstest', password: 'Passw0rd123' }),
    });
    assert.equal(register.status, 201);
    const { accessToken, account } = await register.json();
    const headers = { Authorization: `Bearer ${accessToken}` };

    const db = createDbClient(path.join(dataDir, 'app.db'));
    db.prepare(
      "INSERT INTO user_cards (user_id, kind, item_id, box, due) VALUES (?, 'weird', 'v1', 1, 0)",
    ).run(Number(account.id));
    db.close();

    const broken = await fetch(`${base}/api/v1/progress`, { headers });
    assert.equal(broken.status, 500);
    const body = await broken.json();
    assert.equal(body.error.code, 'server_error');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 5000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill('SIGTERM');
      });
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
