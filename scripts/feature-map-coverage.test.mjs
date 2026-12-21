import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { featureMapCoverage, formatCoverage } from './feature-map-coverage.mjs';

function withRepo(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-coverage-'));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('featureMapCoverage 统计有可执行验证入口的功能页', () => {
  withRepo({
    'docs/feature-map/README.md': '# Feature Map\n',
    'docs/feature-map/covered.md': '# 有验证的功能\n\n## 验证入口\n\n- 自动验证：有。\n- `node scripts/smoke-runtime.mjs`\n',
    'docs/feature-map/uncovered.md': '# 没验证的功能\n\n## 验证入口\n\n- 自动验证：无。\n- 缺少：界面断言\n',
  }, (dir) => {
    const report = featureMapCoverage(dir);
    assert.equal(report.total, 2);
    assert.equal(report.verifiedCount, 1);
    assert.equal(report.unverifiedCount, 1);
    assert.equal(report.percent, 50);
    assert.deepEqual(report.verified.map((page) => page.slug), ['covered']);
    assert.deepEqual(report.unverified.map((page) => page.slug), ['uncovered']);

    const text = formatCoverage(report);
    assert.match(text, /1\/2（50%）/);
    assert.match(text, /待验证（1）：uncovered（没验证的功能）/);
  });
});

test('featureMapCoverage 对缺少目录返回 null', () => {
  withRepo({}, (dir) => {
    assert.equal(featureMapCoverage(dir), null);
    assert.match(formatCoverage(null), /未找到 docs\/feature-map/);
  });
});
