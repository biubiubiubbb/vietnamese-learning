import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// 列出当前所有 session worktree（scripts/session-start.mjs 创建的、分支为 session/* 的），
// 显示路径、分支、HEAD、是否脏、最后提交时间、主工作区 main 是否已包含该分支。
// 只读，不修改任何东西。

function git(args, cwd, allowFail = false) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} 失败：${(result.stderr || result.stdout || '').trim()}`);
  }
  return result.stdout.trim();
}

export function listSessionWorktrees(cwd = process.cwd()) {
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  const out = git(['worktree', 'list', '--porcelain'], top);
  const entries = [];
  let current = {};
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) current = { path: line.slice('worktree '.length) };
    else if (line.startsWith('HEAD ')) current.head = line.slice('HEAD '.length);
    else if (line.startsWith('branch ')) current.branch = line.slice('branch '.length).replace('refs/heads/', '');
    else if (line === '') { if (current.path) entries.push(current); current = {}; }
  }
  if (current.path) entries.push(current);

  const sessions = entries.filter((w) => (w.branch ?? '').startsWith('session/'));
  return sessions.map((w) => {
    const status = git(['status', '--porcelain'], w.path, true) ?? '';
    const dirty = status.length > 0;
    const head = w.head ?? git(['rev-parse', 'HEAD'], w.path, true) ?? '?';
    const lastCommit = git(['log', '-1', '--format=%cI', head], w.path, true) ?? '?';
    // main 是否已包含该分支：branch 的 tip 是否是 main 的祖先
    const merged = git(['merge-base', '--is-ancestor', head, 'main'], top, true) !== null;
    return {
      path: w.path,
      branch: w.branch,
      head: head.slice(0, 7),
      dirty,
      lastCommit,
      mergedIntoMain: merged,
    };
  });
}

function main() {
  const sessions = listSessionWorktrees();
  if (sessions.length === 0) {
    console.log('当前没有 session/* worktree。用 node scripts/session-start.mjs <任务名> 创建一个。');
    return;
  }
  console.log(`共 ${sessions.length} 个 session worktree：\n`);
  for (const s of sessions) {
    console.log(`${s.branch}`);
    console.log(`  路径      ${s.path}`);
    console.log(`  HEAD      ${s.head}`);
    console.log(`  工作区    ${s.dirty ? '有未提交改动' : '干净'}`);
    console.log(`  最后提交  ${s.lastCommit}`);
    console.log(`  已并入main ${s.mergedIntoMain ? '是' : '否'}`);
    console.log();
  }
  console.log('清理已合并且干净的：node scripts/session-clean.mjs（默认 dry-run，--apply 才真删）');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exit(1);
  }
}
