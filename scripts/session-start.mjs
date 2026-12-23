import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 会话入口：为每个 AI 会话创建一个独立 git worktree（session/<slug> 分支），
// 消除多个会话共享同一个检出边改边验证的互踩。只用 Node 内置模块。
//
//   node scripts/session-start.mjs <任务名> [--base origin/main] [--agent claude|none]
//                                          [--prompt '...'] [--install] [--dry-run]

const SCRIPT_ROOT = fileURLToPath(new URL('..', import.meta.url));

function usage() {
  console.log(`用法：node scripts/session-start.mjs <任务名> [选项]

选项：
  --base <ref>        以此为基创建 worktree，默认 origin/main
  --agent <name>      claude：创建后后台启动 claude；none：只打印进入方式（默认 none）
  --prompt <text>     --agent claude 时作为初始 prompt
  --install           创建后在新 worktree 里 npm install（默认跳过，仅打印提示）
  --dry-run           只打印将执行的命令，不实际创建
  -h, --help          显示本帮助
`);
}

function git(args, cwd, allowFail = false) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} 失败：${(result.stderr || result.stdout || '').trim()}`);
  }
  return result.stdout.trim();
}

function slugify(task) {
  const slug = task
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9一-鿿]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug;
}

function parseArgs(argv) {
  const opts = { base: 'origin/main', agent: 'none', prompt: '', install: false, dryRun: false, task: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base') opts.base = argv[++i];
    else if (arg === '--agent') opts.agent = argv[++i];
    else if (arg === '--prompt') opts.prompt = argv[++i];
    else if (arg === '--install') opts.install = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '-h' || arg === '--help') { usage(); process.exit(0); }
    else if (arg.startsWith('--')) throw new Error(`未知选项：${arg}`);
    else if (opts.task === null) opts.task = arg;
    else throw new Error(`多余的位置参数：${arg}`);
  }
  if (opts.agent !== 'claude' && opts.agent !== 'none') throw new Error(`--agent 只能是 claude 或 none，收到 ${opts.agent}`);
  if (!opts.task) { usage(); throw new Error('缺少任务名'); }
  return opts;
}

function repoInfo(cwd) {
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  const gitCommon = git(['rev-parse', '--git-common-dir'], cwd);
  const commonAbs = path.isAbsolute(gitCommon) ? gitCommon : path.resolve(top, gitCommon);
  const mainRoot = path.dirname(commonAbs); // 主检出根目录
  return { top, mainRoot };
}

function existingWorktrees(cwd) {
  const out = git(['worktree', 'list', '--porcelain'], cwd);
  const entries = [];
  let current = {};
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) current = { path: line.slice('worktree '.length) };
    else if (line.startsWith('branch ')) current.branch = line.slice('branch '.length).replace('refs/heads/', '');
    else if (line === '') { if (current.path) entries.push(current); current = {}; }
  }
  if (current.path) entries.push(current);
  return entries;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const slug = slugify(opts.task);
  if (!slug) throw new Error(`任务名「${opts.task}」转换 slug 后为空，请换一个含字母或数字的名字`);
  if (slug.length > 60) throw new Error(`slug「${slug}」过长（>60），请缩短任务名`);

  const { top, mainRoot } = repoInfo(process.cwd());
  if (path.resolve(process.cwd()) !== path.resolve(top)) {
    throw new Error(`请在仓库根目录运行（当前 ${process.cwd()}，仓库根 ${top}）`);
  }

  const branch = `session/${slug}`;
  const repoName = path.basename(mainRoot);
  const target = path.join(path.dirname(mainRoot), 'workspaces', repoName, slug);

  const dry = (msg) => console.log(opts.dryRun ? `[dry-run] ${msg}` : msg);

  // 冲突预检：分支、目录、已存在的同名 worktree 一律报错，不静默复用
  const worktrees = existingWorktrees(top);
  const clashWt = worktrees.find((w) => w.branch === branch || path.resolve(w.path) === path.resolve(target));
  if (clashWt) {
    throw new Error(
      `已存在同名 worktree：${clashWt.path}（分支 ${clashWt.branch ?? '?'}）。\n` +
      `复用方式：cd ${clashWt.path}；若确要重建，先 node scripts/session-clean.mjs --apply 或 git worktree remove ${clashWt.path}`,
    );
  }
  if (git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], top, true) !== null) {
    throw new Error(`分支 ${branch} 已存在。复用：git worktree add ${target} ${branch}；或换个任务名。`);
  }
  if (fs.existsSync(target)) {
    throw new Error(`目标目录已存在：${target}。请先清理或换任务名。`);
  }

  const orcaAvailable = spawnSync('sh', ['-c', 'command -v orca'], { stdio: 'ignore' }).status === 0;

  console.log(`\n会话 worktree 计划：`);
  console.log(`  任务名    ${opts.task}`);
  console.log(`  slug      ${slug}`);
  console.log(`  分支      ${branch}`);
  console.log(`  基线      ${opts.base}`);
  console.log(`  目录      ${target}`);
  console.log(`  安装依赖  ${opts.install ? '是（npm install）' : '否（默认跳过）'}`);
  console.log(`  启动 agent ${opts.agent}`);
  console.log();

  dry(`git fetch origin`);
  dry(`git worktree add -b ${branch} ${target} ${opts.base}`);

  if (opts.dryRun) {
    console.log('\n[dry-run] 以上是将执行的命令，未实际创建。');
  } else {
    console.log('→ git fetch origin');
    git(['fetch', 'origin'], top);
    console.log(`→ git worktree add -b ${branch} ${target} ${opts.base}`);
    git(['worktree', 'add', '-b', branch, target, opts.base], top);
    console.log(`✓ 已创建 ${target}`);
  }

  if (opts.install && !opts.dryRun) {
    console.log('\n→ npm install（新 worktree）');
    execFileSync('npm', ['install'], { cwd: target, stdio: 'inherit' });
  }

  console.log('\n── 进入方式 ─────────────────────────────────────');
  console.log(`cd ${target}`);
  if (!opts.install) console.log('npm install   # 首次进入先装依赖（或用 --install 让脚本代劳）');
  console.log('bash scripts/verify.sh   # 在独立 worktree 里验证，不再踩主检出');

  if (orcaAvailable) {
    console.log('\n推荐（Orca 接管会话管理与端口归属）：');
    const prompt = opts.prompt || `在 ${slug} 这个 worktree 里完成任务：${opts.task}`;
    console.log(`orca worktree create --name ${slug} --repo ${mainRoot} --agent claude --prompt '${prompt.replace(/'/g, "'\\''")}'`);
  }

  if (opts.agent === 'claude' && !opts.dryRun) {
    const logFile = path.join(target, '.session-claude.log');
    const out = fs.openSync(logFile, 'a');
    const args = [];
    if (opts.prompt) args.push(opts.prompt);
    const child = spawn('claude', args, {
      cwd: target,
      detached: true,
      stdio: ['ignore', out, out],
    });
    child.unref();
    console.log(`\n✓ 已在后台启动 claude：pid=${child.pid}，日志 ${logFile}`);
    console.log(`  查看：tail -f ${logFile}`);
  } else if (opts.agent === 'claude' && opts.dryRun) {
    console.log(`\n[dry-run] 将在 ${target} 后台启动 claude${opts.prompt ? `（prompt: ${opts.prompt}）` : ''}，日志 ${target}/.session-claude.log`);
  }
}

try {
  main();
} catch (error) {
  console.error(`\n✗ ${error.message}`);
  process.exit(1);
}
