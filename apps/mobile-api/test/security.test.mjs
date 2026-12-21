import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const REGISTER_LIMIT = 3;
const LOGIN_LIMIT = 4;
const REFRESH_LIMIT = 4;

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

async function startServer(env) {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-mobile-sec-'));
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(port),
      JWT_SECRET: 'security-test-secret',
      NODE_ENV: 'test',
      MOBILE_REGISTER_LIMIT_PER_HOUR: String(REGISTER_LIMIT),
      MOBILE_LOGIN_LIMIT_PER_HOUR: String(LOGIN_LIMIT),
      MOBILE_REFRESH_LIMIT_PER_HOUR: String(REFRESH_LIMIT),
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    dataDir,
    child,
    output: () => output,
    async ready() {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        if (child.exitCode !== null) throw new Error(`服务提前退出：${output}`);
        try {
          const res = await fetch(`${base}/api/v1/auth/login`);
          if (res.status < 500) return;
        } catch {
          // 尚未就绪
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`服务启动超时：${output}`);
    },
    async stop() {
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
    },
  };
}

async function postJson(base, url, body, headers = {}) {
  const res = await fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, headers: res.headers, data };
}

test.describe('mobile-api 安全基线', () => {
  let server;

  test.before(async () => {
    server = await startServer();
    await server.ready();
  });

  test.after(async () => {
    await server?.stop();
  });

  test('注册按 IP 限流：第 MOBILE_REGISTER_LIMIT_PER_HOUR + 1 次返回 429', async () => {
    for (let i = 0; i < REGISTER_LIMIT; i += 1) {
      const res = await postJson(server.base, '/api/v1/auth/register', {
        username: `secreg${i}`,
        password: 'Passw0rd123',
      });
      assert.equal(res.status, 201, `第 ${i + 1} 次注册应成功`);
    }
    const blocked = await postJson(server.base, '/api/v1/auth/register', {
      username: 'secregblocked',
      password: 'Passw0rd123',
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.error.code, 'rate_limited');
    assert.ok(Number(blocked.headers.get('retry-after')) > 0, '应返回 Retry-After');
  });

  test('登录按 IP 限流，并先拒绝已禁用账号', async () => {
    const db = createDbClient(path.join(server.dataDir, 'app.db'));
    db.prepare("UPDATE users SET status = 'disabled' WHERE username = ?").run('secreg0');
    db.close();

    const disabled = await postJson(server.base, '/api/v1/auth/login', {
      username: 'secreg0',
      password: 'Passw0rd123',
    });
    assert.equal(disabled.status, 401);
    assert.equal(disabled.data.error.code, 'invalid_credentials');

    for (let i = 0; i < LOGIN_LIMIT - 1; i += 1) {
      const res = await postJson(server.base, '/api/v1/auth/login', {
        username: 'nobody',
        password: 'wrong-password',
      });
      assert.equal(res.status, 401);
    }
    const blocked = await postJson(server.base, '/api/v1/auth/login', {
      username: 'secreg1',
      password: 'Passw0rd123',
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.error.code, 'rate_limited');
  });

  test('refresh 按 IP 限流：超过 MOBILE_REFRESH_LIMIT_PER_HOUR 后返回 429', async () => {
    for (let i = 0; i < REFRESH_LIMIT; i += 1) {
      const res = await postJson(server.base, '/api/v1/auth/refresh', { refreshToken: 'not-a-real-token' });
      assert.equal(res.status, 401);
    }
    const blocked = await postJson(server.base, '/api/v1/auth/refresh', { refreshToken: 'not-a-real-token' });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.error.code, 'rate_limited');
  });
});

test('refresh 遇到被禁用账号返回 403 account_disabled 并撤销其令牌', async () => {
  const server = await startServer({
    MOBILE_LOGIN_LIMIT_PER_HOUR: '100',
    MOBILE_REFRESH_LIMIT_PER_HOUR: '100',
  });
  try {
    await server.ready();
    const register = await postJson(server.base, '/api/v1/auth/register', {
      username: 'secdisabled',
      password: 'Passw0rd123',
    });
    assert.equal(register.status, 201);
    const refreshToken = register.data.refreshToken;

    const db = createDbClient(path.join(server.dataDir, 'app.db'));
    db.prepare("UPDATE users SET status = 'disabled' WHERE username = ?").run('secdisabled');
    db.close();

    const refreshed = await postJson(server.base, '/api/v1/auth/refresh', { refreshToken });
    assert.equal(refreshed.status, 403);
    assert.equal(refreshed.data.error.code, 'account_disabled');

    const again = await postJson(server.base, '/api/v1/auth/refresh', { refreshToken });
    assert.equal(again.status, 401, '禁用后旧 refresh token 应被撤销');
  } finally {
    await server.stop();
  }
});

test('CORS 缺省只允许登记的本机前端来源，拒绝未知来源', async () => {
  const server = await startServer({ MOBILE_REGISTER_LIMIT_PER_HOUR: '100' });
  try {
    await server.ready();
    const allowed = await fetch(`${server.base}/api/v1/content`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const denied = await fetch(`${server.base}/api/v1/content`, {
      headers: { Origin: 'http://evil.example' },
    });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  } finally {
    await server.stop();
  }
});

test('CORS_ORIGINS 环境变量可覆盖白名单', async () => {
  const server = await startServer({ CORS_ORIGINS: 'https://app.example.com, https://admin.example.com' });
  try {
    await server.ready();
    const allowed = await fetch(`${server.base}/api/v1/content`, {
      headers: { Origin: 'https://app.example.com' },
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.example.com');

    const denied = await fetch(`${server.base}/api/v1/content`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  } finally {
    await server.stop();
  }
});

test('NODE_ENV=production 且未设置 JWT_SECRET 时启动退出码非 0', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-mobile-jwt-'));
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(await freePort()),
      NODE_ENV: 'production',
      JWT_SECRET: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`生产模式缺少 JWT_SECRET 时不应继续运行：${output}`));
    }, 20_000);
    child.on('exit', (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  fs.rmSync(dataDir, { recursive: true, force: true });
  assert.notEqual(code, 0);
  assert.match(output, /JWT_SECRET/);
});
