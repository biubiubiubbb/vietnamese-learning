import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSharedMainGuard } from './session-guard.mjs';

// 反例优先：先锁定「在 main 上带脏改动跑全量验证」必须 FAIL 的判定逻辑，
// 再让 guard 实现满足它。这是结构性强制的机器可检部分。
test('main 分支 + 工作区有未提交改动 → FAIL，提示开独立会话', () => {
  const result = evaluateSharedMainGuard({ branch: 'main', dirty: true, allow: false });
  assert.equal(result.ok, false);
  assert.match(result.message, /main/);
  assert.match(result.message, /session-start\.mjs/);
});

test('main 分支 + 工作区干净 → 允许（主人只读验证）', () => {
  const result = evaluateSharedMainGuard({ branch: 'main', dirty: false, allow: false });
  assert.equal(result.ok, true);
});

test('非 main 分支（独立 worktree）→ 即使脏也允许', () => {
  for (const branch of ['session/fix-login', 'feat/xyz', 'biubiubiubbb/session-worktree']) {
    const result = evaluateSharedMainGuard({ branch, dirty: true, allow: false });
    assert.equal(result.ok, true, `分支 ${branch} 应被允许`);
  }
});

test('detached HEAD（CI checkout）→ 允许，不当成 main', () => {
  const result = evaluateSharedMainGuard({ branch: 'HEAD', dirty: false, allow: false });
  assert.equal(result.ok, true);
});

test('VIET_ALLOW_SHARED_MAIN=1 → main 上带脏改动也放行（明确豁免）', () => {
  const result = evaluateSharedMainGuard({ branch: 'main', dirty: true, allow: true });
  assert.equal(result.ok, true);
});
