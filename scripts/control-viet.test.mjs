import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { doctorReport, parseArgs, USAGE } from './control-viet.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'control-viet.mjs');
const PACKAGES = ['api', 'web', 'admin', 'mobile-api', 'mobile', 'shared', 'mobile-contracts'];

function writeFile(file, mtimeSeconds) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'export {};\n');
  fs.utimesSync(file, mtimeSeconds, mtimeSeconds);
}

function makeRepoFixture({ withDeps = true, withBuilds = true, fresh = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-control-'));
  const oldTime = Math.floor(Date.now() / 1000) - 1000;
  const newTime = oldTime + 500;

  const sources = [
    'apps/api/src/index.ts',
    'apps/web/src/main.tsx',
    'apps/web/index.html',
    'apps/admin/src/main.tsx',
    'apps/admin/index.html',
    'apps/mobile-api/src/index.ts',
    'packages/shared/src/index.ts',
    'packages/mobile-contracts/src/index.ts',
  ];
  for (const source of sources) writeFile(path.join(dir, source), oldTime);

  if (withDeps) {
    for (const name of PACKAGES) fs.mkdirSync(path.join(dir, 'node_modules', '@viet', name), { recursive: true });
    for (const bin of ['tsx', 'tsup']) fs.mkdirSync(path.join(dir, 'node_modules', '.bin', bin), { recursive: true });
  }

  if (withBuilds) {
    const artifacts = fresh ? newTime : oldTime - 500;
    const outputs = [
      'apps/api/dist/index.js',
      'apps/web/dist/index.html',
      'apps/admin/dist/index.html',
      'apps/mobile-api/dist/index.js',
    ];
    for (const output of outputs) {
      const file = path.join(dir, output);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'built\n');
      if (fresh) fs.utimesSync(file, artifacts, artifacts);
      else fs.utimesSync(file, oldTime, oldTime); // 与源码同时间：视为不旧于源码；下面单独构造过期
    }
  }
  return dir;
}

function freeProbe() {
  return async () => 'free';
}

test('doctor 成功路径：依赖完整、端口空闲、构建产物不旧于源码时 PASS', async () => {
  const dir = makeRepoFixture();
  try {
    const report = await doctorReport({ root: dir, probe: freeProbe() });
    assert.equal(report.ok, true);
    assert.equal(report.checks.some((item) => item.level === 'FAIL'), false);
    assert.ok(report.checks.some((item) => item.level === 'PASS' && item.label.includes('依赖已安装')));
    assert.ok(report.checks.some((item) => item.level === 'PASS' && item.label.includes('构建产物存在且不旧于源码')));
    assert.ok(report.checks.some((item) => item.label.includes('端口 8787')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor 失败路径：缺依赖与缺构建产物给出 FAIL 与下一步', async () => {
  const dir = makeRepoFixture({ withDeps: false, withBuilds: false });
  try {
    const report = await doctorReport({ root: dir, probe: freeProbe() });
    assert.equal(report.ok, false);
    const failures = report.checks.filter((item) => item.level === 'FAIL');
    assert.ok(failures.some((item) => item.label.includes('node_modules') && item.hint.includes('npm install')));
    assert.ok(failures.some((item) => item.label.includes('构建产物缺失') && item.hint.includes('npm run build')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor 过期与端口占用：给出 WARN 但不误判为 FAIL', async () => {
  const dir = makeRepoFixture();
  try {
    const future = Math.floor(Date.now() / 1000) + 500;
    fs.utimesSync(path.join(dir, 'apps/api/src/index.ts'), future, future);
    const report = await doctorReport({ root: dir, probe: async () => 'occupied' });
    assert.equal(report.ok, true);
    assert.ok(report.checks.some((item) => item.level === 'WARN' && item.label.includes('已被占用')));
    assert.ok(report.checks.some((item) => item.level === 'WARN' && item.label.includes('构建产物可能过期')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor 命令行在失败仓库上退出码为 1 并输出 FAIL 原因', () => {
  const dir = makeRepoFixture({ withDeps: false, withBuilds: false });
  try {
    const result = spawnSync(process.execPath, [SCRIPT, 'doctor', '--root', dir], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /\[FAIL\].*node_modules/);
    assert.match(result.stdout, /doctor 结果：FAIL/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('未知参数输出用法并以非 0 退出码结束', () => {
  const unknown = spawnSync(process.execPath, [SCRIPT, 'frobnicate'], { encoding: 'utf8' });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /未知子命令「frobnicate」/);
  assert.ok(unknown.stderr.includes(USAGE.split('\n')[0]));

  const empty = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /缺少子命令/);

  const badSmoke = spawnSync(process.execPath, [SCRIPT, 'smoke', 'nope'], { encoding: 'utf8' });
  assert.equal(badSmoke.status, 2);
  assert.match(badSmoke.stderr, /未知 smoke 组「nope」/);
});

test('parseArgs 解析 smoke/up/db 子命令与非法参数', () => {
  assert.deepEqual(parseArgs(['smoke', 'runtime']), { command: 'smoke', group: 'runtime' });
  assert.deepEqual(parseArgs(['smoke', 'web']), { command: 'smoke', group: 'web' });
  assert.deepEqual(parseArgs(['up', '--services', 'api']), { command: 'up', options: { services: ['api'] } });
  assert.deepEqual(parseArgs(['db', '--path', 'x.db', '--in-place']), {
    command: 'db',
    args: ['--path', 'x.db', '--in-place'],
  });
  assert.match(parseArgs(['doctor', '--root']).error, /--root/);
  assert.match(parseArgs(['smoke']).error, /runtime 或 web/);
  assert.match(parseArgs(['smoke', 'runtime', 'extra']).error, /不认识的参数/);
});
