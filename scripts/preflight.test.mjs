import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts/preflight.mjs');

function createReadyEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-preflight-'));
  for (const rel of [
    'apps/api/dist/index.js',
    'apps/web/dist/index.html',
    'apps/admin/dist/index.html',
    'apps/mobile-api/dist/index.js',
  ]) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, 'stub');
  }
  const dbPath = path.join(dir, 'app.db');
  fs.writeFileSync(dbPath, 'sqlite-stub');
  const env = {
    PATH: process.env.PATH ?? '',
    NODE_ENV: 'production',
    JWT_SECRET: 'a-strong-production-secret-123',
    ADMIN_PASSWORD: 'AdminPass-123456',
    CORS_ORIGINS: 'https://app.example.com,https://admin.example.com',
    MOBILE_REGISTER_LIMIT_PER_HOUR: '10',
    MOBILE_LOGIN_LIMIT_PER_HOUR: '30',
    MOBILE_REFRESH_LIMIT_PER_HOUR: '60',
    PREFLIGHT_ROOT: dir,
    PREFLIGHT_DB_PATH: dbPath,
  };
  return { dir, dbPath, env };
}

function runPreflight(env, args = []) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env,
  });
}

function without(env, key) {
  const copy = { ...env };
  delete copy[key];
  return copy;
}

test('全部就绪时输出 PREFLIGHT PASSED 且退出码 0，并列出解析后的 CORS 来源', () => {
  const { dir, env } = createReadyEnv();
  try {
    const result = runPreflight(env);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /\[PASS\] JWT_SECRET/);
    assert.match(result.stdout, /\[PASS\] ADMIN_PASSWORD/);
    assert.match(result.stdout, /\[PASS\] CORS_ORIGINS\s+已设置，解析后来源：https:\/\/app\.example\.com, https:\/\/admin\.example\.com/);
    assert.match(result.stdout, /\[PASS\] 数据库文件/);
    assert.match(result.stdout, /\[PASS\] 构建产物/);
    assert.ok(result.stdout.trim().endsWith('PREFLIGHT PASSED'), result.stdout);
    assert.ok(!result.stdout.includes('[FAIL]'), result.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('缺 JWT_SECRET 时 FAIL', () => {
  const { dir, env } = createReadyEnv();
  try {
    const result = runPreflight(without(env, 'JWT_SECRET'));
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /\[FAIL\] JWT_SECRET\s+未设置/);
    assert.ok(result.stdout.trim().endsWith('PREFLIGHT FAILED'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('JWT_SECRET 用了开发默认值时 FAIL', () => {
  const { dir, env } = createReadyEnv();
  try {
    const result = runPreflight({ ...env, JWT_SECRET: 'mobile-dev-secret' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /\[FAIL\] JWT_SECRET\s+仍是开发默认值 mobile-dev-secret/);
    assert.match(result.stdout, /PREFLIGHT FAILED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('限流额度不是合法正整数（负数、零、小数、非数字）时 FAIL', () => {
  const { dir, env } = createReadyEnv();
  try {
    for (const bad of ['-5', '0', '1.5', 'abc']) {
      const result = runPreflight({ ...env, MOBILE_LOGIN_LIMIT_PER_HOUR: bad });
      assert.equal(result.status, 1, `${bad}: ${result.stdout}`);
      assert.match(result.stdout, /\[FAIL\] MOBILE_LOGIN_LIMIT_PER_HOUR/);
      assert.match(result.stdout, /PREFLIGHT FAILED/);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('未设置 ADMIN_PASSWORD 时 FAIL 并明确提示弱默认 admin123', () => {
  const { dir, env } = createReadyEnv();
  try {
    const result = runPreflight(without(env, 'ADMIN_PASSWORD'));
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /\[FAIL\] ADMIN_PASSWORD\s+未设置，首次启动将使用内置弱默认密码 admin123/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('未设置 CORS_ORIGINS 时 FAIL 并提示当前只放行本机来源', () => {
  const { dir, env } = createReadyEnv();
  try {
    const result = runPreflight(without(env, 'CORS_ORIGINS'));
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /\[FAIL\] CORS_ORIGINS\s+未设置，当前只放行默认本机来源：http:\/\/localhost:5173/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('数据库文件或构建产物缺失时 FAIL', () => {
  const { dir, env, dbPath } = createReadyEnv();
  try {
    const missingDb = runPreflight({ ...env, PREFLIGHT_DB_PATH: path.join(dir, 'absent.db') });
    assert.equal(missingDb.status, 1);
    assert.match(missingDb.stdout, /\[FAIL\] 数据库文件\s+不存在/);

    fs.rmSync(path.join(dir, 'apps/web/dist/index.html'));
    const missingArtifact = runPreflight(env);
    assert.equal(missingArtifact.status, 1);
    assert.match(missingArtifact.stdout, /\[FAIL\] 构建产物\s+缺少：apps\/web\/dist\/index\.html/);
    assert.ok(fs.existsSync(dbPath));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('开发模式不依赖生产环境变量：缺失项只 WARN，仍然 PREFLIGHT PASSED', () => {
  const { dir, env } = createReadyEnv();
  try {
    const devEnv = { PATH: process.env.PATH ?? '', PREFLIGHT_ROOT: dir, PREFLIGHT_DB_PATH: env.PREFLIGHT_DB_PATH };
    const result = runPreflight(devEnv, ['--mode=dev']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /\[WARN\] JWT_SECRET/);
    assert.match(result.stdout, /\[WARN\] ADMIN_PASSWORD/);
    assert.match(result.stdout, /\[WARN\] CORS_ORIGINS/);
    assert.match(result.stdout, /\[PASS\] MOBILE_REGISTER_LIMIT_PER_HOUR\s+未设置，使用默认值 10/);
    assert.ok(result.stdout.trim().endsWith('PREFLIGHT PASSED'));

    const badLimit = runPreflight({ ...devEnv, MOBILE_REFRESH_LIMIT_PER_HOUR: '-1' }, ['--mode=dev']);
    assert.equal(badLimit.status, 1, '显式配置非法值在开发模式下也 FAIL');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
