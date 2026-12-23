import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRepo, RULE_IDS } from './check-structure.mjs';
import { ROOT } from './lib.mjs';

function withRepo(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-structure-'));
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

function violationsOf(dir, rule) {
  return checkRepo(dir).violations.filter((violation) => violation.rule === rule);
}

const CLEAN_MOBILE_API = {
  'apps/mobile-api/src/modules/content.ts': [
    "import type { VocabDto } from '@viet/mobile-contracts/types';",
    'export const vocab: VocabDto[] = [];',
  ].join('\n'),
};

test('no-type-suppression 拦截 @ts-ignore、eslint-disable 与 as any', () => {
  withRepo({
    'apps/api/src/a.ts': [
      '// @ts-ignore',
      'export const a = (null as unknown as { x: number }).x;',
      'export const b = {} as any;',
      '// eslint-disable-next-line no-console',
      'export const c = 1;',
    ].join('\n'),
  }, (dir) => {
    const violations = violationsOf(dir, 'no-type-suppression');
    assert.equal(violations.length, 3);
    assert.deepEqual(violations.map((item) => item.line), [1, 3, 4]);
  });

  withRepo({ 'apps/api/src/clean.ts': 'export const value: number = 1;\n' }, (dir) => {
    assert.deepEqual(violationsOf(dir, 'no-type-suppression'), []);
  });
});

test('no-any 拦截所有应用与共享包里的 any 类型', () => {
  withRepo({
    'apps/web/src/a.ts': 'export const a: any = 1;\n',
    'apps/mobile/src/b.ts': 'export const b: any[] = [];\n',
    'packages/shared/src/c.ts': 'export type C = Record<string, any>;\n',
    'apps/api/src/d.ts': 'type Row = any;\nexport function f(row: Row) { return row; }\n',
    'apps/mobile-api/src/e.ts': 'export const rows: Array<any> = [];\n',
    'apps/api/src/db.ts': 'export function ok(value: unknown): string { return String(value); }\n',
  }, (dir) => {
    const violations = violationsOf(dir, 'no-any');
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      'apps/api/src/d.ts',
      'apps/mobile-api/src/e.ts',
      'apps/mobile/src/b.ts',
      'apps/web/src/a.ts',
      'packages/shared/src/c.ts',
    ]);
  });
});

test('packages-stay-pure 拦截共享包依赖外部模块或跨包引用，放行包内相对导入与测试文件', () => {
  withRepo({
    'packages/shared/src/bad.ts': [
      "import fs from 'node:fs';",
      "import { x } from '../../apps/web/src/main';",
    ].join('\n'),
    'packages/shared/src/good.ts': "import type { Pos } from './types';\nexport type P = Pos;\n",
    'packages/mobile-contracts/src/leitner.test.ts': "import test from 'node:test';\ntest('x', () => {});\n",
  }, (dir) => {
    const violations = violationsOf(dir, 'packages-stay-pure');
    assert.equal(violations.length, 2);
    assert.ok(violations.every((item) => item.file === 'packages/shared/src/bad.ts'));
  });
});

test('app-import-boundaries 拦截跨 app 导入与不允许的 @viet 包', () => {
  withRepo({
    'apps/web/src/bad.ts': [
      "import { x } from '@viet/mobile-contracts';",
      "import { y } from '../../api/src/db';",
      "import { z } from '@viet/shared/types';",
    ].join('\n'),
    'apps/api/src/good.ts': "import { POS_LABEL } from '@viet/shared/types';\nexport { POS_LABEL };\n",
    'apps/mobile-api/src/db.ts': "export const dbPath = new URL('../../api/data/app.db', import.meta.url);\n",
  }, (dir) => {
    const violations = violationsOf(dir, 'app-import-boundaries');
    assert.equal(violations.length, 2);
    assert.deepEqual(violations.map((item) => item.line), [1, 2]);
    assert.match(violations[0].message, /@viet\/mobile-contracts/);
    assert.match(violations[1].message, /跨 app/);
  });
});

test("app-import-boundaries 允许 mobile-api 与 mobile 引用 @viet/shared，但禁止跨 app 相对导入", () => {
  withRepo({
    "apps/mobile-api/src/progress.ts": "import { nextLeitnerBox } from '@viet/shared/leitner';\nexport { nextLeitnerBox };\n",
    "apps/mobile/app/index.tsx": "import { checkAnswer } from '@viet/shared/quiz';\nexport { checkAnswer };\n",
    "apps/mobile-api/src/bad.ts": "import { readFileSync } from '../../api/src/db';\nexport { readFileSync };\n",
  }, (dir) => {
    const violations = violationsOf(dir, "app-import-boundaries");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "apps/mobile-api/src/bad.ts",
    ]);
  });
});
test("quiz-single-source 拦截在 packages/shared 之外定义的判分函数", () => {
  withRepo({
    "apps/web/src/lib/quiz.ts": "export function checkAnswer(input: string, answer: string) {\n  return input === answer;\n}\n",
    "apps/mobile/src/judge.ts": "export const stripTones = (s: string) => s;\n",
    "packages/shared/src/quiz.ts": "export function checkAnswer(input: string, answer: string) {\n  return input === answer;\n}\n",
  }, (dir) => {
    const violations = violationsOf(dir, "quiz-single-source");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "apps/mobile/src/judge.ts",
      "apps/web/src/lib/quiz.ts",
    ]);
    assert.ok(violations.every((item) => /@viet\/shared\/quiz/.test(item.message)));
  });
});

test('no-legacy-mobile-tables 拦截旧版 mobile_* 账号与进度表名', () => {
  withRepo({
    'apps/mobile-api/src/modules/progress.ts': "export const q = 'SELECT * FROM mobile_cards';\n",
    'apps/api/src/accounts.ts': "export const q = 'SELECT * FROM mobile_users';\n",
    'packages/shared/src/server/db-schema.ts': 'export interface MobileUsersRow { id: number; }\n',
    'apps/mobile-api/src/modules/auth.ts': "export const q = 'INSERT INTO user_refresh_tokens';\n",
  }, (dir) => {
    const violations = violationsOf(dir, 'no-legacy-mobile-tables');
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      'apps/api/src/accounts.ts',
      'apps/mobile-api/src/modules/progress.ts',
      'packages/shared/src/server/db-schema.ts',
    ]);
  });
});
test("mobile-no-rn-alert 拦截 apps/mobile 使用 react-native 的 Alert（RN Web 空实现），放行自绘弹窗组件", () => {
  withRepo({
    "apps/mobile/app/(tabs)/profile.tsx": "import { Alert, Text } from 'react-native';\nexport function confirm() {\n  Alert.alert('退出登录', '退出后本地会话将被清除。', []);\n}\n",
    "apps/mobile/src/features/notify.ts": "import { Alert as RNAlert } from 'react-native';\nexport function notify(message: string) {\n  RNAlert.alert('评分没同步', message);\n}\n",
    "apps/mobile/src/components/ConfirmDialog.tsx": "import { Modal, Pressable, Text } from 'react-native';\nexport const parts = [Modal, Pressable, Text];\n",
    "apps/web/src/lib/noise.ts": "import { Alert } from 'react-native';\nexport const x = Alert;\n",
  }, (dir) => {
    const violations = violationsOf(dir, "mobile-no-rn-alert");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "apps/mobile/app/(tabs)/profile.tsx",
      "apps/mobile/src/features/notify.ts",
    ]);
    assert.ok(violations.every((item) => /ConfirmDialog/.test(item.message)));
  });
});

test('mobile-api-uses-contracts 拦截本地重抄契约类型与缺失的契约导入', () => {
  withRepo({
    'apps/mobile-api/src/modules/content.ts': [
      'export interface VocabDto {',
      '  id: string;',
      '}',
      'export interface PronunciationPayload { tones: unknown[]; }',
    ].join('\n'),
  }, (dir) => {
    const violations = violationsOf(dir, 'mobile-api-uses-contracts');
    assert.ok(violations.some((item) => /未从 @viet\/mobile-contracts 导入/.test(item.message)));
    assert.ok(violations.some((item) => item.line === 1 && /VocabDto/.test(item.message)));
    assert.ok(violations.some((item) => item.line === 4 && /PronunciationPayload/.test(item.message)));
  });

  withRepo(CLEAN_MOBILE_API, (dir) => {
    assert.deepEqual(violationsOf(dir, 'mobile-api-uses-contracts'), []);
  });
});

test('mobile-api-uses-contracts 能抓出改造前的历史 content.ts', () => {
  const oldSource = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/legacy-mobile-api-content.ts'), 'utf8');
  withRepo({ 'apps/mobile-api/src/modules/content.ts': oldSource }, (dir) => {
    const violations = violationsOf(dir, 'mobile-api-uses-contracts');
    assert.ok(violations.length >= 5, `旧版 content.ts 应报出多处违例，实际 ${violations.length}`);
    assert.ok(violations.some((item) => /VocabDto/.test(item.message)));
    assert.ok(violations.some((item) => /PronunciationPayload/.test(item.message)));
  });
});

test("leitner 间隔计算只允许在 packages/shared，其他包出现间隔常量表或实现会报红", () => {
  withRepo({
    "apps/api/src/a.ts": "const BOX_DAYS = [0, 1, 2, 4, 7, 15];\nexport const x = BOX_DAYS;\n",
    "apps/mobile-api/src/b.ts": "export const LEITNER_INTERVAL_DAYS = [1, 2, 4, 7, 15] as const;\n",
    "apps/web/src/c.ts": "function nextCard(box: number) { return [1, 2, 4, 7, 15][box]; }\n",
    "packages/shared/src/leitner.ts": "export const LEITNER_INTERVAL_DAYS = [1, 2, 4, 7, 15] as const;\n",
  }, (dir) => {
    const violations = violationsOf(dir, "leitner-single-source");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "apps/api/src/a.ts",
      "apps/mobile-api/src/b.ts",
      "apps/web/src/c.ts",
    ]);
  });
});

test("packages-stay-pure 允许 mobile-contracts 引用共享的间隔实现，其余外部依赖仍报红", () => {
  withRepo({
    "packages/mobile-contracts/src/leitner.ts": "export { nextLeitnerBox } from '@viet/shared/leitner';\n",
    "packages/mobile-contracts/src/bad.ts": "import { x } from '@viet/shared/curriculum';\n",
    "packages/shared/src/bad.ts": "import { x } from '@viet/shared/leitner';\n",
  }, (dir) => {
    const violations = violationsOf(dir, "packages-stay-pure");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "packages/mobile-contracts/src/bad.ts",
      "packages/shared/src/bad.ts",
    ]);
  });
});

test("password-hash-single-source 拦截在共享包之外定义的 hashPassword/verifyPassword 与 scrypt 格式实现", () => {
  withRepo({
    "apps/api/src/auth.ts": "export function hashPassword(password: string) { return `x:${password}`; }\n",
    "apps/mobile-api/src/modules/auth.ts": "import crypto from 'node:crypto';\nexport function verifyPassword(password: string, salt: string) { return crypto.scryptSync(password, salt, 64); }\n",
    "apps/api/src/b.ts": "export const legacy = (salt: string) => `scrypt${salt}$hash`;\n",
    "packages/shared/src/server/password.ts": "import crypto from 'node:crypto';\nexport function hashPassword(p: string) { return crypto.scryptSync(p, 's', 64); }\n",
  }, (dir) => {
    const violations = violationsOf(dir, "password-hash-single-source");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "apps/api/src/auth.ts",
      "apps/api/src/b.ts",
      "apps/mobile-api/src/modules/auth.ts",
    ]);
  });
});

test("packages-stay-pure 只允许 packages/shared/src/server 引用 node: 内置，前端共享模块与第三方依赖仍报红", () => {
  withRepo({
    "packages/shared/src/server/password.ts": "import crypto from 'node:crypto';\nexport const x = crypto;\n",
    "packages/shared/src/leitner.ts": "import crypto from 'node:crypto';\nexport const y = crypto;\n",
    "packages/shared/src/server/bad.ts": "import fs from 'node:fs';\nimport x from 'lodash';\nexport const z = [fs, x];\n",
  }, (dir) => {
    const violations = violationsOf(dir, "packages-stay-pure");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "packages/shared/src/leitner.ts",
      "packages/shared/src/server/bad.ts",
    ]);
  });
});

test("shared-utils-single-source 拦截在共享包之外定义 DbClient/now/jsonParse 与直接 new DatabaseSync", () => {
  withRepo({
    "apps/api/src/db.ts": "type DbClient = { prepare(sql: string): unknown };\nexport const db = new DatabaseSync('x') as unknown as DbClient;\n",
    "apps/mobile-api/src/db.ts": "export function now(): number { return Date.now(); }\n",
    "apps/mobile-api/src/util.ts": "export function jsonParse(text: string) { return JSON.parse(text); }\n",
    "apps/web/src/util.ts": "export const now = () => Date.now();\n",
    "packages/shared/src/server/db.ts": "export interface DbClient { prepare(sql: string): unknown }\nexport function now(): number { return Date.now(); }\nexport function jsonParse(text: string) { return JSON.parse(text); }\nexport function createDbClient() { return new DatabaseSync('x'); }\n",
  }, (dir) => {
    const violations = violationsOf(dir, "shared-utils-single-source");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "apps/api/src/db.ts",
      "apps/mobile-api/src/db.ts",
      "apps/mobile-api/src/util.ts",
      "apps/web/src/util.ts",
    ]);
  });
});

test('web-content-reexport-only 只允许再导出，live.ts 例外', () => {
  withRepo({
    'apps/web/src/content/vocab.ts': "export * from '@viet/shared/vocab';\nexport const extra = 1;\n",
    'apps/web/src/content/types.ts': "export * from '@viet/shared/types';\n",
    'apps/web/src/content/live.ts': 'export async function hydrateContent() { return true; }\n',
  }, (dir) => {
    const violations = violationsOf(dir, 'web-content-reexport-only');
    assert.equal(violations.length, 1);
    assert.equal(violations[0].file, 'apps/web/src/content/vocab.ts');
    assert.equal(violations[0].line, 2);
  });
});

test('no-console-in-ui 拦截调试日志，放行 console.error', () => {
  withRepo({
    'apps/web/src/a.ts': "console.log('x');\nconsole.error('y');\n",
    'apps/admin/src/b.tsx': "console.debug('z');\n",
    'apps/api/src/c.ts': "console.log('allowed in api');\n",
  }, (dir) => {
    const violations = violationsOf(dir, 'no-console-in-ui');
    assert.deepEqual(violations.map((item) => `${item.file}:${item.line}`).sort(), [
      'apps/admin/src/b.tsx:1',
      'apps/web/src/a.ts:1',
    ]);
  });
});

test("feature-map-verification-entries 要求每个功能页有「验证入口」小节且引用路径真实存在", () => {
  withRepo({
    "docs/feature-map/README.md": "# Feature Map\n",
    "docs/feature-map/missing-section.md": "# 某功能\n\n## 子功能\n- 一个子功能\n",
    "docs/feature-map/bad-path.md": "# 某功能\n\n## 验证入口\n- \`node scripts/not-exist.mjs\`\n",
    "docs/feature-map/ok.md": "# 某功能\n\n## 验证入口\n- \`bash scripts/verify.sh\`\n",
    "scripts/verify.sh": "#!/bin/sh\n",
  }, (dir) => {
    const violations = violationsOf(dir, "feature-map-verification-entries");
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      "docs/feature-map/bad-path.md",
      "docs/feature-map/missing-section.md",
    ]);
    assert.match(violations.find((item) => item.file.endsWith("bad-path.md")).message, /not-exist\.mjs/);
  });
});

test("feature-map-verification-entries 要求 docs/feature-map/README.md 存在", () => {
  withRepo({
    "docs/feature-map/ok.md": "# 某功能\n\n## 验证入口\n- \`bash scripts/verify.sh\`\n",
    "scripts/verify.sh": "#!/bin/sh\n",
  }, (dir) => {
    const violations = violationsOf(dir, "feature-map-verification-entries");
    assert.deepEqual(violations.map((item) => item.file), ["docs/feature-map/README.md"]);
  });
});

test('web-practice-live-content 拦截练习链路重新引用静态内容常量', () => {
  withRepo({
    'apps/web/src/pages/PracticePage.tsx': "import { VOCAB } from '../content/vocab';\nexport const a = VOCAB;\n",
    'apps/web/src/pages/LessonPracticePage.tsx': "import { exercisesOfLesson } from '../content/sentences';\nexport const b = exercisesOfLesson;\n",
    'apps/web/src/components/SentencePractice.tsx': "import { lessonById } from '../content/curriculum';\nexport const c = lessonById;\n",
    'apps/web/src/pages/VocabularyPage.tsx': "import { VOCAB } from '../content/vocab';\nexport const d = VOCAB;\n",
    'apps/web/src/lib/liveContent.ts': "export const x = 1;\n",
  }, (dir) => {
    const violations = violationsOf(dir, 'web-practice-live-content');
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      'apps/web/src/components/SentencePractice.tsx',
      'apps/web/src/pages/LessonPracticePage.tsx',
      'apps/web/src/pages/PracticePage.tsx',
    ]);
  });
});

test('test-scripts-use-glob 拦截把目录传给 node --test 的写法', () => {
  withRepo({
    'package.json': JSON.stringify({ name: 'root', scripts: { test: 'npm run test --workspaces --if-present' } }),
    'apps/mobile/package.json': JSON.stringify({ name: '@viet/mobile', scripts: { test: 'node --test src' } }),
    'apps/api/package.json': JSON.stringify({ name: '@viet/api', scripts: { test: 'node --import tsx --test "test/*.test.mjs"' } }),
    'scripts/verify.sh': 'node --test scripts/*.test.mjs\n',
  }, (dir) => {
    const violations = violationsOf(dir, 'test-scripts-use-glob');
    assert.deepEqual(violations.map((item) => item.file).sort(), ['apps/mobile/package.json']);
    assert.match(violations[0].message, /glob/);
  });
});

test('no-git-history-in-tests 拦截测试与脚本里依赖 git 历史对象的写法', () => {
  withRepo({
    'apps/api/test/x.test.mjs': "execFileSync('git', ['show', 'HEAD~1:apps/api/src/a.ts']);\n",
    'scripts/some.mjs': "execFileSync('git', ['log', '--oneline']);\n",
    'apps/api/src/ok.ts': 'export const a = 1;\n',
  }, (dir) => {
    const violations = violationsOf(dir, 'no-git-history-in-tests');
    assert.deepEqual(violations.map((item) => item.file).sort(), ['apps/api/test/x.test.mjs', 'scripts/some.mjs']);
  });
});

test('db-client-single-source 拦截在共享客户端之外直接 new DatabaseSync 或引入 node:sqlite', () => {
  withRepo({
    'scripts/a.mjs': "import { DatabaseSync } from 'node:sqlite';\nconst db = new DatabaseSync('x.db');\n",
    'apps/api/test/b.test.mjs': "const db = new DatabaseSync('x.db');\n",
    'apps/api/src/c.ts': "import { DatabaseSync } from 'node:sqlite';\n",
    'packages/shared/src/server/db.ts': "import { DatabaseSync } from 'node:sqlite';\n",
    'packages/shared/src/server/db.test.ts': "import { createDbClient } from './db';\n",
  }, (dir) => {
    const violations = violationsOf(dir, 'db-client-single-source');
    assert.deepEqual(violations.map((item) => item.file).sort(), [
      'apps/api/src/c.ts',
      'apps/api/test/b.test.mjs',
      'scripts/a.mjs',
    ]);
  });
});

test('session-isolation-enforced 要求 verify.sh 调用 session-guard 且四个 session 脚本齐全', () => {
  withRepo({
    'scripts/verify.sh': '#!/bin/bash\nnpm test\nnode scripts/check-structure.mjs\n',
    'scripts/session-guard.mjs': 'export const x = 1;\n',
    'scripts/session-start.mjs': 'export const x = 1;\n',
    'scripts/session-list.mjs': 'export const x = 1;\n',
    'scripts/session-clean.mjs': 'export const x = 1;\n',
    '.github/workflows/ci.yml': 'name: CI\nsteps:\n  - run: bash scripts/verify.sh\n',
    'AGENTS.md': '# 约定\n',
  }, (dir) => {
    const violations = violationsOf(dir, 'session-isolation-enforced');
    // verify.sh 没调用 session-guard、CI 没设豁免变量、AGENTS.md 没会话隔离小节 → 3 处
    assert.equal(violations.length, 3);
    const files = violations.map((item) => item.file).sort();
    assert.deepEqual(files, ['.github/workflows/ci.yml', 'AGENTS.md', 'scripts/verify.sh']);
  });
});

test('session-isolation-enforced 在守卫接入 + 脚本齐全 + CI 豁免 + 文档齐备时放行', () => {
  withRepo({
    'scripts/verify.sh': '#!/bin/bash\nnode scripts/session-guard.mjs\nnpm test\n',
    'scripts/session-guard.mjs': 'export const x = 1;\n',
    'scripts/session-start.mjs': 'export const x = 1;\n',
    'scripts/session-list.mjs': 'export const x = 1;\n',
    'scripts/session-clean.mjs': 'export const x = 1;\n',
    '.github/workflows/ci.yml': 'name: CI\nsteps:\n  - run: bash scripts/verify.sh\n    env:\n      VIET_ALLOW_SHARED_MAIN: "1"\n',
    'AGENTS.md': '# 约定\n\n## 会话隔离（硬规则）\n- 必须独立 worktree\n',
  }, (dir) => {
    assert.deepEqual(violationsOf(dir, 'session-isolation-enforced'), []);
  });
});

test('当前仓库通过全部结构规则', () => {
  const result = checkRepo(ROOT);
  assert.deepEqual(result.violations, []);
  assert.equal(RULE_IDS.length, result.rules.length);
});
