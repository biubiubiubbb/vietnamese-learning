/**
 * 部署前置检查：检查生产必需的环境变量、数据库文件与构建产物。
 *
 * 用法：
 *   node scripts/preflight.mjs                 # 默认按生产标准检查
 *   node scripts/preflight.mjs --mode=dev      # 开发环境轻量检查：缺失的生产变量只提示不失败
 *
 * 可选环境变量：
 *   PREFLIGHT_ROOT      构建产物根目录（默认仓库根目录）
 *   PREFLIGHT_DB_PATH   数据库文件路径（默认 DATA_DIR/app.db 或 apps/api/data/app.db）
 *   DATA_DIR            与 apps/api 一致的数据目录
 *
 * 输出逐项 [PASS] / [FAIL] / [WARN]，最后一行 PREFLIGHT PASSED 或 PREFLIGHT FAILED；有 FAIL 时退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEV_JWT_SECRET = 'mobile-dev-secret';
const DEFAULT_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:8081',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:8081',
];
const RATE_LIMIT_VARS = [
  ['MOBILE_REGISTER_LIMIT_PER_HOUR', 10],
  ['MOBILE_LOGIN_LIMIT_PER_HOUR', 30],
  ['MOBILE_REFRESH_LIMIT_PER_HOUR', 60],
];
const ARTIFACTS = [
  'apps/api/dist/index.js',
  'apps/web/dist/index.html',
  'apps/admin/dist/index.html',
  'apps/mobile-api/dist/index.js',
];

function parseMode(argv) {
  const arg = argv.find((item) => item.startsWith('--mode='));
  const mode = arg ? arg.slice('--mode='.length) : process.env.PREFLIGHT_MODE;
  if (mode === undefined || mode === '') return 'production';
  if (mode !== 'production' && mode !== 'dev') {
    throw new Error(`未知的 mode：${mode}（允许 production 或 dev）`);
  }
  return mode;
}

function parsePositiveInt(raw) {
  const value = Number(raw);
  return /^\d+$/.test(raw.trim()) && Number.isInteger(value) && value > 0;
}

export function evaluatePreflight({ env, mode, root }) {
  const strict = mode === 'production';
  const items = [];
  const add = (status, name, detail) => items.push({ status, name, detail });
  const prodRequirement = (ok, name, problemDetail, okDetail) => {
    if (ok) add('PASS', name, okDetail);
    else add(strict ? 'FAIL' : 'WARN', name, `${problemDetail}${strict ? '' : '（开发模式仅提示）'}`);
  };

  const nodeEnv = env.NODE_ENV ?? '(未设置)';
  if (env.NODE_ENV === 'production') add('PASS', 'NODE_ENV', 'production');
  else add(strict ? 'WARN' : 'PASS', 'NODE_ENV', `${nodeEnv}，运行时不会启用生产校验（部署时应设为 production）`);

  const jwt = env.JWT_SECRET ?? '';
  if (jwt && jwt !== DEV_JWT_SECRET) {
    add('PASS', 'JWT_SECRET', `已设置（长度 ${jwt.length}）`);
  } else {
    const problem = !jwt ? '未设置，生产环境 mobile-api 会拒绝启动' : `仍是开发默认值 ${DEV_JWT_SECRET}，不能用于生产`;
    prodRequirement(false, 'JWT_SECRET', problem);
  }

  if (env.ADMIN_PASSWORD) {
    add('PASS', 'ADMIN_PASSWORD', `已设置（长度 ${env.ADMIN_PASSWORD.length}），后台账号 ${env.ADMIN_USERNAME || 'admin'} 使用该密码`);
  } else {
    prodRequirement(false, 'ADMIN_PASSWORD', '未设置，首次启动将使用内置弱默认密码 admin123，请显式设置 ADMIN_PASSWORD');
  }

  const rawCors = (env.CORS_ORIGINS ?? '').trim();
  if (rawCors) {
    const origins = rawCors.split(',').map((item) => item.trim()).filter(Boolean);
    if (origins.length === 0) {
      add(strict ? 'FAIL' : 'WARN', 'CORS_ORIGINS', '已设置但解析后为空，请填写逗号分隔的来源');
    } else {
      add('PASS', 'CORS_ORIGINS', `已设置，解析后来源：${origins.join(', ')}`);
    }
  } else {
    prodRequirement(
      false,
      'CORS_ORIGINS',
      `未设置，当前只放行默认本机来源：${DEFAULT_CORS_ORIGINS.join(', ')}`,
    );
  }

  for (const [name, fallback] of RATE_LIMIT_VARS) {
    const raw = env[name];
    if (raw === undefined || raw.trim() === '') {
      const status = strict ? 'WARN' : 'PASS';
      add(status, name, `未设置，使用默认值 ${fallback}`);
      continue;
    }
    if (parsePositiveInt(raw)) {
      add('PASS', name, `已设置为 ${raw.trim()}`);
    } else {
      add('FAIL', name, `取值 ${JSON.stringify(raw)} 不是合法正整数`);
    }
  }

  const dbPath = env.PREFLIGHT_DB_PATH
    ? path.resolve(env.PREFLIGHT_DB_PATH)
    : env.DATA_DIR
      ? path.resolve(env.DATA_DIR, 'app.db')
      : path.join(root, 'apps/api/data/app.db');
  if (fs.existsSync(dbPath)) {
    try {
      fs.accessSync(dbPath, fs.constants.R_OK);
      const sizeKb = Math.round(fs.statSync(dbPath).size / 1024);
      add('PASS', '数据库文件', `存在且可读：${dbPath}（${sizeKb} KB）`);
    } catch {
      add('FAIL', '数据库文件', `存在但不可读：${dbPath}`);
    }
  } else {
    add(strict ? 'FAIL' : 'WARN', '数据库文件', `不存在：${dbPath}`);
  }

  const missingArtifacts = ARTIFACTS.filter((rel) => !fs.existsSync(path.join(root, rel)));
  if (missingArtifacts.length === 0) {
    add('PASS', '构建产物', `${ARTIFACTS.length} 个产物齐全（api / web / admin / mobile-api）`);
  } else {
    add(strict ? 'FAIL' : 'WARN', '构建产物', `缺少：${missingArtifacts.join(', ')}（先运行 npm run build）`);
  }

  const failed = items.filter((item) => item.status === 'FAIL');
  return { items, passed: failed.length === 0, mode };
}

function main() {
  const mode = parseMode(process.argv.slice(2));
  const root = process.env.PREFLIGHT_ROOT ? path.resolve(process.env.PREFLIGHT_ROOT) : ROOT;
  const { items, passed } = evaluatePreflight({ env: process.env, mode, root });
  console.log(`preflight 模式：${mode === 'production' ? '生产（production）' : '开发（dev，生产项缺失只提示）'}`);
  for (const item of items) {
    console.log(`[${item.status}] ${item.name.padEnd(32)} ${item.detail}`);
  }
  console.log(passed ? 'PREFLIGHT PASSED' : 'PREFLIGHT FAILED');
  process.exit(passed ? 0 : 1);
}

try {
  main();
} catch (error) {
  console.log(`[FAIL] ${error instanceof Error ? error.message : String(error)}`);
  console.log('PREFLIGHT FAILED');
  process.exit(1);
}
