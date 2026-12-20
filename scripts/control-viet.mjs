#!/usr/bin/env node
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

export const DEFAULT_PORTS = {
  api: 8787,
  web: 5173,
  admin: 5174,
  'mobile-api': 3001,
};

export const USAGE = `control-viet —— 越语学堂本地验证控制台

用法（在仓库根目录执行）：
  node scripts/control-viet.mjs doctor [--root <dir>]
      检查 Node 版本、依赖安装、端口占用（8787/5173/5174/3001）与构建产物新鲜度
  node scripts/control-viet.mjs up [--services api,web]
      后台启动 api（dev:api，8787）与 web（dev:web，5173），日志在 .viet/logs/，pid 在 .viet/run/
  node scripts/control-viet.mjs down
      停止由 up 启动的本地服务
  node scripts/control-viet.mjs status
      查看本地服务进程与端口状态
  node scripts/control-viet.mjs smoke <runtime|web>
      单独跑某个 smoke 组（runtime=scripts/smoke-runtime.mjs，web=scripts/smoke-web.mjs）
  node scripts/control-viet.mjs db [--path <db>] [--in-place]
      只读数据库体检（代理 scripts/check-db.mjs）
  node scripts/control-viet.mjs verify
      运行完整验证（bash scripts/verify.sh）

退出码：0 成功；1 检查失败或进程启动失败；2 参数错误（会打印本用法）。`;

const MIN_NODE = [22, 5];
const WORKSPACE_PACKAGES = ['api', 'web', 'admin', 'mobile-api', 'mobile', 'shared', 'mobile-contracts'];
const BUILD_TARGETS = [
  { name: 'api', artifact: 'apps/api/dist/index.js', sources: ['apps/api/src', 'packages/shared/src'] },
  { name: 'web', artifact: 'apps/web/dist/index.html', sources: ['apps/web/src', 'apps/web/index.html', 'packages/shared/src'] },
  { name: 'admin', artifact: 'apps/admin/dist/index.html', sources: ['apps/admin/src', 'apps/admin/index.html', 'packages/shared/src'] },
  {
    name: 'mobile-api',
    artifact: 'apps/mobile-api/dist/index.js',
    sources: ['apps/mobile-api/src', 'packages/shared/src', 'packages/mobile-contracts/src'],
  },
];
const SKIP_DIRS = new Set(['node_modules', 'dist', '.expo', '.git', '.viet']);
const SMOKE_GROUPS = {
  runtime: 'scripts/smoke-runtime.mjs',
  web: 'scripts/smoke-web.mjs',
};
const DEV_COMMANDS = {
  api: { command: 'npm', args: ['run', 'dev:api'], port: DEFAULT_PORTS.api, url: `http://127.0.0.1:${DEFAULT_PORTS.api}/api/config` },
  web: { command: 'npm', args: ['run', 'dev:web'], port: DEFAULT_PORTS.web, url: `http://127.0.0.1:${DEFAULT_PORTS.web}/` },
};

function parseNodeVersion(version) {
  const [major, minor] = String(version).replace(/^v/, '').split('.').map((part) => Number.parseInt(part, 10));
  return [major, minor];
}

function nodeVersionOk(version) {
  const [major, minor] = parseNodeVersion(version);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return false;
  if (major > MIN_NODE[0]) return true;
  if (major < MIN_NODE[0]) return false;
  return minor >= MIN_NODE[1];
}

export function probePort(port, host = '127.0.0.1', timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    let settled = false;
    const finish = (status) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(status);
    };
    socket.setTimeout(timeoutMs, () => finish('free'));
    socket.once('connect', () => finish('occupied'));
    socket.once('error', () => finish('free'));
  });
}

function newestMtime(target) {
  if (!fs.existsSync(target)) return null;
  const stat = fs.statSync(target);
  if (stat.isFile()) return stat.mtimeMs;
  let newest = null;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const child = path.join(target, entry.name);
    const value = entry.isDirectory() ? newestMtime(child) : fs.statSync(child).mtimeMs;
    if (value === null) continue;
    if (newest === null || value > newest) newest = value;
  }
  return newest;
}

export function checkNode(version = process.versions.node) {
  const ok = nodeVersionOk(version);
  return {
    level: ok ? 'PASS' : 'FAIL',
    label: `Node 版本 v${version}（要求 >= ${MIN_NODE.join('.')}）`,
    hint: ok ? null : `升级 Node 到 >= ${MIN_NODE.join('.')} 后重试`,
  };
}

export function checkDependencies(root = DEFAULT_ROOT) {
  const checks = [];
  const modulesDir = path.join(root, 'node_modules');
  if (!fs.existsSync(modulesDir)) {
    checks.push({
      level: 'FAIL',
      label: '依赖未安装（缺少 node_modules）',
      hint: '在仓库根目录运行 npm install',
    });
    return checks;
  }
  const missing = WORKSPACE_PACKAGES.filter((name) => !fs.existsSync(path.join(modulesDir, '@viet', name)));
  if (missing.length > 0) {
    checks.push({
      level: 'FAIL',
      label: `workspace 链接缺失：${missing.map((name) => `node_modules/@viet/${name}`).join('、')}`,
      hint: '在仓库根目录运行 npm install，确认 npm workspaces 链接已建立',
    });
  } else {
    checks.push({
      level: 'PASS',
      label: `依赖已安装（node_modules 与 ${WORKSPACE_PACKAGES.length} 个 @viet/* workspace 链接完整）`,
      hint: null,
    });
  }
  const binaries = ['tsx', 'tsup'];
  const missingBins = binaries.filter((name) => !fs.existsSync(path.join(modulesDir, '.bin', name)));
  if (missingBins.length > 0) {
    checks.push({
      level: 'FAIL',
      label: `缺少可执行依赖：${missingBins.join('、')}`,
      hint: '在仓库根目录运行 npm install',
    });
  }
  return checks;
}

export async function checkPorts(ports = DEFAULT_PORTS, probe = probePort) {
  const checks = [];
  for (const [name, port] of Object.entries(ports)) {
    const status = await probe(port);
    if (status === 'occupied') {
      checks.push({
        level: 'WARN',
        label: `端口 ${port}（${name}）已被占用`,
        hint: `如果这是已启动的服务可忽略；要重启先运行 node scripts/control-viet.mjs down，或用 PORT 环境变量换端口`,
      });
    } else {
      checks.push({ level: 'PASS', label: `端口 ${port}（${name}）空闲`, hint: null });
    }
  }
  return checks;
}

export function checkBuilds(root = DEFAULT_ROOT) {
  const checks = [];
  for (const target of BUILD_TARGETS) {
    const artifactPath = path.join(root, target.artifact);
    if (!fs.existsSync(artifactPath)) {
      checks.push({
        level: 'FAIL',
        label: `构建产物缺失：${target.artifact}（${target.name}）`,
        hint: '运行 npm run build（或 npm run build -w @viet/' + target.name + '）',
      });
      continue;
    }
    const artifactMtime = fs.statSync(artifactPath).mtimeMs;
    let newestSource = null;
    for (const source of target.sources) {
      const value = newestMtime(path.join(root, source));
      if (value !== null && (newestSource === null || value > newestSource)) newestSource = value;
    }
    if (newestSource !== null && newestSource > artifactMtime) {
      checks.push({
        level: 'WARN',
        label: `构建产物可能过期：${target.artifact}（源码比产物新）`,
        hint: '运行 npm run build 重新构建后再跑 dist smoke',
      });
    } else {
      checks.push({ level: 'PASS', label: `构建产物存在且不旧于源码：${target.artifact}`, hint: null });
    }
  }
  return checks;
}

export async function doctorReport({
  root = DEFAULT_ROOT,
  ports = DEFAULT_PORTS,
  probe = probePort,
  version = process.versions.node,
} = {}) {
  const checks = [
    checkNode(version),
    ...checkDependencies(root),
    ...(await checkPorts(ports, probe)),
    ...checkBuilds(root),
  ];
  return { ok: checks.every((item) => item.level !== 'FAIL'), checks };
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function runDir(root) {
  return path.join(root, '.viet', 'run');
}

function logDir(root) {
  return path.join(root, '.viet', 'logs');
}

function pidFile(root, name) {
  return path.join(runDir(root), `${name}.pid`);
}

function readPid(root, name) {
  const file = pidFile(root, name);
  if (!fs.existsSync(file)) return null;
  try {
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof record.pid !== 'number') return null;
    return record;
  } catch {
    return null;
  }
}

async function waitForPort(port, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await probePort(port)) === 'occupied') return true;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

function tailLog(file, lines = 20) {
  if (!fs.existsSync(file)) return '';
  const content = fs.readFileSync(file, 'utf8').trimEnd().split('\n');
  return content.slice(-lines).join('\n');
}

export async function up({ root = DEFAULT_ROOT, services = ['api', 'web'] } = {}) {
  fs.mkdirSync(runDir(root), { recursive: true });
  fs.mkdirSync(logDir(root), { recursive: true });
  for (const name of services) {
    const spec = DEV_COMMANDS[name];
    if (!spec) {
      console.error(`未知服务「${name}」，可选：${Object.keys(DEV_COMMANDS).join(', ')}`);
      return 2;
    }
    const existing = readPid(root, name);
    if (existing && isAlive(existing.pid)) {
      console.log(`${name} 已在运行（pid=${existing.pid}，端口 ${spec.port}）`);
      continue;
    }
    fs.rmSync(pidFile(root, name), { force: true });
    const logFile = path.join(logDir(root), `${name}.log`);
    const fd = fs.openSync(logFile, 'a');
    const child = spawn(spec.command, spec.args, {
      cwd: root,
      env: process.env,
      detached: true,
      stdio: ['ignore', fd, fd],
    });
    child.unref();
    fs.closeSync(fd);
    if (typeof child.pid !== 'number') {
      console.error(`${name} 启动失败：没有拿到进程 pid`);
      return 1;
    }
    fs.writeFileSync(
      pidFile(root, name),
      `${JSON.stringify({ name, pid: child.pid, port: spec.port, command: `${spec.command} ${spec.args.join(' ')}`, startedAt: new Date().toISOString() }, null, 2)}\n`,
    );
    const ready = await waitForPort(spec.port);
    if (!ready) {
      console.error(`${name} 启动后 20 秒内端口 ${spec.port} 未就绪，日志末尾：\n${tailLog(logFile)}`);
      console.error(`下一步：查看 ${path.relative(root, logFile)}，或先运行 node scripts/control-viet.mjs doctor 排查依赖与端口`);
      return 1;
    }
    console.log(`${name} 已启动：pid=${child.pid}，地址 ${spec.url}，日志 ${path.relative(root, logFile)}`);
  }
  console.log('停止服务：node scripts/control-viet.mjs down');
  return 0;
}

export function down({ root = DEFAULT_ROOT } = {}) {
  const services = Object.keys(DEV_COMMANDS);
  let stopped = 0;
  for (const name of services) {
    const record = readPid(root, name);
    if (!record) {
      console.log(`${name}：没有 pid 记录，跳过`);
      continue;
    }
    if (!isAlive(record.pid)) {
      fs.rmSync(pidFile(root, name), { force: true });
      console.log(`${name}：进程 ${record.pid} 已退出，清理过期 pid 文件`);
      continue;
    }
    try {
      process.kill(-record.pid, 'SIGTERM');
    } catch {
      try {
        process.kill(record.pid, 'SIGTERM');
      } catch {
        // 进程可能刚好退出
      }
    }
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && isAlive(record.pid)) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
    if (isAlive(record.pid)) {
      try {
        process.kill(-record.pid, 'SIGKILL');
      } catch {
        try {
          process.kill(record.pid, 'SIGKILL');
        } catch {
          // 忽略
        }
      }
    }
    fs.rmSync(pidFile(root, name), { force: true });
    stopped += 1;
    console.log(`${name}：已停止（pid=${record.pid}）`);
  }
  console.log(`共停止 ${stopped} 个服务`);
  return 0;
}

export async function status({ root = DEFAULT_ROOT } = {}) {
  for (const [name, spec] of Object.entries(DEV_COMMANDS)) {
    const record = readPid(root, name);
    const alive = record ? isAlive(record.pid) : false;
    const portState = await probePort(spec.port);
    const pidPart = record ? `pid=${record.pid}（${alive ? '运行中' : '已退出'}）` : '无 pid 记录';
    console.log(`${name}：${pidPart}，端口 ${spec.port} ${portState === 'occupied' ? '被占用' : '空闲'}`);
  }
  return 0;
}

function runInherit(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) {
    console.error(`执行 ${command} 失败：${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

export function parseArgs(argv) {
  const args = [...argv];
  if (args.length === 0) return { command: null, error: '缺少子命令' };
  const command = args.shift();
  if (command === '--help' || command === '-h' || command === 'help') return { command: 'help' };
  if (command === 'doctor') {
    const options = { root: DEFAULT_ROOT };
    while (args.length > 0) {
      const arg = args.shift();
      if (arg === '--root') {
        const value = args.shift();
        if (!value) return { command: null, error: '--root 需要一个目录参数' };
        options.root = path.resolve(value);
      } else {
        return { command: null, error: `doctor 不认识的参数「${arg}」` };
      }
    }
    return { command: 'doctor', options };
  }
  if (command === 'up') {
    const options = { services: ['api', 'web'] };
    while (args.length > 0) {
      const arg = args.shift();
      if (arg === '--services') {
        const value = args.shift();
        if (!value) return { command: null, error: '--services 需要逗号分隔的服务名（api,web）' };
        options.services = value.split(',').map((item) => item.trim()).filter(Boolean);
      } else {
        return { command: null, error: `up 不认识的参数「${arg}」` };
      }
    }
    return { command: 'up', options };
  }
  if (command === 'down') {
    if (args.length > 0) return { command: null, error: `down 不认识的参数「${args[0]}」` };
    return { command: 'down' };
  }
  if (command === 'status') {
    if (args.length > 0) return { command: null, error: `status 不认识的参数「${args[0]}」` };
    return { command: 'status' };
  }
  if (command === 'smoke') {
    const group = args.shift();
    if (!group) return { command: null, error: 'smoke 需要指定组：runtime 或 web' };
    if (!Object.hasOwn(SMOKE_GROUPS, group)) {
      return { command: null, error: `未知 smoke 组「${group}」，可选：${Object.keys(SMOKE_GROUPS).join('、')}` };
    }
    if (args.length > 0) return { command: null, error: `smoke 不认识的参数「${args[0]}」` };
    return { command: 'smoke', group };
  }
  if (command === 'db') {
    return { command: 'db', args };
  }
  if (command === 'verify') {
    if (args.length > 0) return { command: null, error: `verify 不认识的参数「${args[0]}」` };
    return { command: 'verify' };
  }
  return { command: null, error: `未知子命令「${command}」` };
}

export async function main(argv = process.argv.slice(2), root = DEFAULT_ROOT) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    console.error(`错误：${parsed.error}\n`);
    console.error(USAGE);
    return 2;
  }
  switch (parsed.command) {
    case 'help':
      console.log(USAGE);
      return 0;
    case 'doctor': {
      const report = await doctorReport({ root: parsed.options.root });
      console.log('control-viet doctor');
      for (const item of report.checks) {
        console.log(`  [${item.level}] ${item.label}${item.hint ? ` — 下一步：${item.hint}` : ''}`);
      }
      console.log(report.ok ? 'doctor 结果：PASS' : 'doctor 结果：FAIL');
      return report.ok ? 0 : 1;
    }
    case 'up':
      return up({ root, services: parsed.options.services });
    case 'down':
      return down({ root });
    case 'status':
      return status({ root });
    case 'smoke': {
      const script = SMOKE_GROUPS[parsed.group];
      console.log(`运行 smoke 组 ${parsed.group}：node ${script}`);
      return runInherit(process.execPath, [script], root);
    }
    case 'db':
      return runInherit(process.execPath, ['scripts/check-db.mjs', ...parsed.args], root);
    case 'verify':
      return runInherit('bash', ['scripts/verify.sh'], root);
    default:
      console.error(USAGE);
      return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then((code) => {
    process.exitCode = code;
  });
}
