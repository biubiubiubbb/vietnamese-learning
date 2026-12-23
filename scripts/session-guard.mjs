import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// 会话隔离守卫：在共享主检出（main 分支）上带脏改动跑全量验证会互相踩，
// 这里把它变成硬失败。主检出只用于合并与「干净的只读验证」。
// 独立 worktree（session/<slug> 或其它分支）、CI 的 detached HEAD、
// 以及明确设置 VIET_ALLOW_SHARED_MAIN=1 的豁免场景都不受影响。

export function evaluateSharedMainGuard({ branch, dirty, allow }) {
  if (allow) return { ok: true };
  if (branch !== 'main') return { ok: true };
  if (!dirty) return { ok: true };
  return {
    ok: false,
    message: [
      '禁止在共享主检出（main 分支）上带未提交改动跑全量验证。',
      '每个 AI 会话必须先用独立 worktree 隔离，避免多个会话边改边验证互相踩：',
      '  node scripts/session-start.mjs <任务名>',
      '然后在打印出的新 worktree 目录里改代码、跑 bash scripts/verify.sh。',
      '主检出的 main 只用于合并与干净的只读验证；确需在此豁免请显式设置 VIET_ALLOW_SHARED_MAIN=1。',
    ].join('\n'),
  };
}

function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function main() {
  const cwd = process.cwd();
  const allow = process.env.VIET_ALLOW_SHARED_MAIN === '1';
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  if (branch === null) {
    // 不在 git 仓库里（例如把构建产物拷到别处验证）时不阻断
    return;
  }
  const status = git(['status', '--porcelain'], cwd) ?? '';
  const dirty = status.length > 0;
  const result = evaluateSharedMainGuard({ branch, dirty, allow });
  if (!result.ok) {
    console.error(`SESSION GUARD FAILED\n${result.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
