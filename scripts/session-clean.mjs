import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listSessionWorktrees } from './session-list.mjs';

// 清理 session worktree：只删「已合并进 main 且工作区干净」的，其余一律跳过并说明原因。
// 默认 dry-run（只打印将删除/跳过的清单），--apply 才真删。

function git(args, cwd, allowFail = false) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    if (allowFail) return null;
    throw new Error(`git ${args.join(' ')} 失败：${(result.stderr || result.stdout || '').trim()}`);
  }
  return result.stdout.trim();
}

function main() {
  const apply = process.argv.includes('--apply');
  const cwd = process.cwd();
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  const currentPath = path.resolve(cwd);
  const sessions = listSessionWorktrees(cwd);

  if (sessions.length === 0) {
    console.log('没有 session/* worktree 需要清理。');
    return;
  }

  console.log(apply ? '模式：--apply（将真正删除下列「已合并且干净」的 worktree）\n' : '模式：dry-run（仅预览，加 --apply 才真删）\n');

  const toRemove = [];
  for (const s of sessions) {
    const selfHere = path.resolve(s.path) === currentPath;
    if (!s.mergedIntoMain) {
      console.log(`跳过 ${s.branch}：尚未合并进 main（先合并，或确认要丢弃再手动 git worktree remove）`);
      continue;
    }
    if (s.dirty) {
      console.log(`跳过 ${s.branch}：工作区有未提交改动（先提交或清理）`);
      continue;
    }
    if (selfHere) {
      console.log(`跳过 ${s.branch}：你正位于该 worktree 内，不能在内部删除自己`);
      continue;
    }
    toRemove.push(s);
    console.log(`${apply ? '删除' : '将删'} ${s.branch}：${s.path}（已并入 main 且干净）`);
  }

  if (toRemove.length === 0) {
    console.log('\n没有可清理的 worktree。');
    return;
  }

  if (!apply) {
    console.log(`\n共 ${toRemove.length} 个可清理。加 --apply 执行删除。`);
    return;
  }

  for (const s of toRemove) {
    git(['worktree', 'remove', s.path], top);
    // 分支已并入 main，安全删除（-d 而非 -D，未合并时 git 会拒绝）
    git(['branch', '-d', s.branch], top, true);
    console.log(`✓ 已删除 ${s.path} 并移除分支 ${s.branch}`);
  }
  console.log('\n完成。');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exit(1);
  }
}
