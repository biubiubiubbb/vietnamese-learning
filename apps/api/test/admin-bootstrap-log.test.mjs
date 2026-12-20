import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const API_DIR = path.resolve(import.meta.dirname, '..');

async function startAndReadBootstrapLog(env) {
  const port = 9300 + Math.floor(Math.random() * 400);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-admin-log-'));
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: API_DIR,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), ADMIN_PASSWORD: '', ...env },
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
        const res = await fetch(`http://127.0.0.1:${port}/api/config`);
        if (res.ok) break;
      } catch {
        // 尚未就绪
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return output;
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('首次创建管理员时日志不包含明文密码，只说明来源', async () => {
  const secret = 'SuperSecretAdmin-Pass-987';
  const output = await startAndReadBootstrapLog({ ADMIN_PASSWORD: secret });
  assert.ok(output.includes('管理员账号 admin 已就绪'), `应提示管理员已就绪：${output.slice(0, 400)}`);
  assert.ok(output.includes('ADMIN_PASSWORD'), '应说明密码来自 ADMIN_PASSWORD');
  assert.ok(!output.includes(secret), '日志中不得出现 ADMIN_PASSWORD 明文');
});

test('未设置 ADMIN_PASSWORD 时日志不包含内置默认密码', async () => {
  const output = await startAndReadBootstrapLog({});
  assert.ok(output.includes('管理员账号 admin 已就绪'));
  assert.ok(!output.includes('admin123'), '日志中不得出现内置默认密码');
});
