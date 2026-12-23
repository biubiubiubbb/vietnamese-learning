import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CODE_FILE = /\.(ts|tsx|mjs|cjs|js|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.expo', '.git', 'coverage']);

const ALLOWED_WORKSPACE_DEPS = {
  api: ['@viet/shared'],
  web: ['@viet/shared'],
  admin: ['@viet/shared'],
  'mobile-api': ['@viet/mobile-contracts', '@viet/shared'],
  mobile: ['@viet/mobile-contracts', '@viet/shared'],
};

// 共享包之间允许的定向依赖：mobile-contracts 的 Leitner 适配层复用 shared 的唯一纯函数实现
const ALLOWED_PACKAGE_CROSS_IMPORTS = {
  'packages/mobile-contracts': ['@viet/shared/leitner'],
};

// Leitner 间隔算法的唯一实现归 packages/shared 所有；其他包只能导入/再导出
const LEITNER_SINGLE_SOURCE_SCOPE = 'packages/shared/';
const LEITNER_DEFINITION_PATTERNS = [
  {
    pattern: /\b(?:const|let|var)\s+[\w$]*(?:BOX_DAYS|INTERVAL_DAYS)[\w$]*\s*(?::[^=]+)?=/,
    label: '本地间隔常量表',
  },
  {
    pattern: /\b\[\s*[01]\s*,\s*2\s*,\s*4\s*,\s*7\s*,\s*15\s*\]/,
    label: '本地间隔数组字面量',
  },
  {
    pattern: /\bfunction\s+(?:nextCard|nextLeitnerBox|leitnerIntervalDays|leitnerDueAt)\b/,
    label: '本地间隔计算函数',
  },
  {
    pattern: /\b(?:const|let)\s+(?:nextCard|nextLeitnerBox|leitnerIntervalDays|leitnerDueAt)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
    label: '本地间隔计算函数',
  },
];

// 判分逻辑的唯一实现归 packages/shared 所有；其余包只能导入调用
const QUIZ_SINGLE_SOURCE_FILE = 'packages/shared/src/quiz.ts';
const QUIZ_DEFINITION_PATTERNS = [
  {
    pattern: /\bfunction\s+(?:normalizeAnswer|stripTones|checkFill|checkAnswer|evaluateAnswer)\b/,
    label: '本地判分函数',
  },
  {
    pattern: /\b(?:const|let)\s+(?:normalizeAnswer|stripTones|checkFill|checkAnswer|evaluateAnswer)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
    label: '本地判分函数',
  },
];
const CONTRACT_DTO_NAMES = [
  'AccountDto',
  'AuthSessionDto',
  'VocabDto',
  'SentenceDto',
  'SentenceDetailDto',
  'LessonSummaryDto',
  'UnitDto',
  'LessonDetailDto',
  'ContentBundleDto',
  'PronunciationPayload',
  'AudioIndexDto',
  'ReviewCardDto',
  'LearningProgressDto',
  'GradeReviewCardRequest',
  'GradeReviewCardResponse',
];

function walk(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else if (CODE_FILE.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
}

export function collectSourceFiles(rootDir) {
  const absolute = [];
  for (const group of ['apps', 'packages']) {
    const groupDir = path.join(rootDir, group);
    if (!fs.existsSync(groupDir)) continue;
    for (const entry of fs.readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const base = path.join(groupDir, entry.name);
      if (group === 'apps') {
        walk(path.join(base, 'src'), absolute);
        walk(path.join(base, 'app'), absolute);
      } else {
        walk(path.join(base, 'src'), absolute);
      }
    }
  }
  return absolute.map((file) => ({
    path: path.relative(rootDir, file).split(path.sep).join('/'),
    text: fs.readFileSync(file, 'utf8'),
  }));
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function importSpecifiers(text) {
  const results = [];
  const patterns = [
    /(?:^|[^\w$])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g,
    /(?:^|[^\w$])import\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      results.push({ specifier: match[1], index: (match.index ?? 0) + match[0].indexOf(match[1]) });
    }
  }
  return results;
}

function inScope(file, scopes) {
  return scopes.some((scope) => file.startsWith(scope));
}

const FEATURE_MAP_PATH_PREFIXES = ['scripts/', 'apps/', 'packages/', 'docs/', '.claude/'];

function featureMapPathTokens(text) {
  const tokens = new Set();
  for (const match of text.matchAll(/`([^`\n]+)`/g)) {
    for (const raw of match[1].split(/\s+/)) {
      const token = raw.replace(/[),.;:]+$/, '');
      if (!FEATURE_MAP_PATH_PREFIXES.some((prefix) => token.startsWith(prefix))) continue;
      if (token.includes('/dist/') || token.includes('*')) continue;
      tokens.add(token);
    }
  }
  return [...tokens];
}

function verificationSectionOf(text) {
  const lines = text.split('\n');
  let start = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (/^##\s+.*验证入口/.test(lines[index])) {
      start = index;
      break;
    }
  }
  if (start === -1) return null;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n');
}

const RULES = [
  {
    id: 'no-type-suppression',
    description: '禁止 @ts-ignore、@ts-expect-error、@ts-nocheck、eslint-disable 与 as any；修类型，不让编译器闭嘴',
    check({ files }) {
      const violations = [];
      const pattern = /@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|\bas\s+any\b/;
      for (const file of files) {
        const lines = file.text.split('\n');
        lines.forEach((line, index) => {
          const match = pattern.exec(line);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: `发现类型压制「${match[0]}」，请修正真实类型`,
            });
          }
        });
      }
      return violations;
    },
  },
  {
    id: 'no-any',
    description: '所有 apps 与 packages 的代码禁止 any 类型；外部数据在边界解析为具体类型',
    check({ files }) {
      const violations = [];
      const pattern = /(?:[:=]\s*any\b|<any>|\bany\[\]|Record<[^>]*\bany\b)/;
      for (const file of files) {
        const lines = file.text.split('\n');
        lines.forEach((line, index) => {
          const match = pattern.exec(line);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: `发现 any 类型「${match[0]}」，请在边界解析后使用具体类型`,
            });
          }
        });
      }
      return violations;
    },
  },
  {
    id: 'packages-stay-pure',
    description: 'packages/* 只放纯数据与类型，只能相对导入本包内的文件，不得依赖外部模块',
    check({ files }) {
      const violations = [];
      for (const file of files) {
        if (!file.path.startsWith('packages/')) continue;
        if (file.path.endsWith('.test.ts') || file.path.endsWith('.test.mjs')) continue;
        const packageDir = file.path.split('/').slice(0, 2).join('/');
        for (const { specifier, index } of importSpecifiers(file.text)) {
          const line = lineOf(file.text, index);
          if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
            const allowedCross = ALLOWED_PACKAGE_CROSS_IMPORTS[packageDir] ?? [];
            if (specifier.startsWith('@viet/') && allowedCross.includes(specifier)) continue;
            if (file.path.startsWith('packages/shared/src/server/') && specifier.startsWith('node:')) continue;
            violations.push({
              rule: this.id,
              file: file.path,
              line,
              message: `共享包不得依赖外部模块「${specifier}」`,
            });
            continue;
          }
          const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file.path), specifier));
          if (!resolved.startsWith(`${packageDir}/`)) {
            violations.push({
              rule: this.id,
              file: file.path,
              line,
              message: `共享包不得引用包外文件「${specifier}」`,
            });
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'leitner-single-source',
    description: 'Leitner 间隔计算只允许在 packages/shared 定义（唯一纯函数），其余包只能导入调用，不得自建间隔常量表或同名实现',
    check({ files }) {
      const violations = [];
      for (const file of files) {
        if (file.path.startsWith(LEITNER_SINGLE_SOURCE_SCOPE)) continue;
        if (file.path.endsWith('.test.ts') || file.path.endsWith('.test.mjs')) continue;
        for (const { pattern, label } of LEITNER_DEFINITION_PATTERNS) {
          const match = pattern.exec(file.text);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: lineOf(file.text, match.index ?? 0),
              message: `发现${label}「${match[0].trim()}」，请改为从 @viet/shared/leitner 导入`,
            });
            break;
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'quiz-single-source',
    description: '判分逻辑只允许在 packages/shared/src/quiz.ts 定义，web 与 mobile 共用同一份，其余包不得自建判分实现',
    check({ files }) {
      const violations = [];
      for (const file of files) {
        if (file.path === QUIZ_SINGLE_SOURCE_FILE) continue;
        if (file.path.endsWith('.test.ts') || file.path.endsWith('.test.mjs')) continue;
        for (const { pattern, label } of QUIZ_DEFINITION_PATTERNS) {
          const match = pattern.exec(file.text);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: lineOf(file.text, match.index ?? 0),
              message: `发现${label}「${match[0].trim()}」，请改为从 @viet/shared/quiz 导入`,
            });
            break;
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'password-hash-single-source',
    description: '密码哈希实现只允许在 packages/shared 的 server 模块定义，其余包不得自建 hashPassword/verifyPassword 或 scrypt 格式实现',
    check({ files }) {
      const violations = [];
      const patterns = [
        /\bfunction\s+(?:hashPassword|verifyPassword)\b/,
        /\b(?:const|let)\s+(?:hashPassword|verifyPassword)\s*=/,
        /\bscryptSync\b/,
        /\bscrypt\$/,
      ];
      for (const file of files) {
        if (file.path.startsWith('packages/shared/')) continue;
        if (file.path.endsWith('.test.ts') || file.path.endsWith('.test.mjs')) continue;
        for (const pattern of patterns) {
          const match = pattern.exec(file.text);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: lineOf(file.text, match.index ?? 0),
              message: `发现本地密码哈希实现「${match[0].trim()}」，请改为从 @viet/shared/server/password 导入`,
            });
            break;
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'shared-utils-single-source',
    description: 'DbClient/DbStatement、createDbClient、now、jsonParse 这类共享工具只允许在 packages/shared 定义，其余包不得重复实现或直接 new DatabaseSync',
    check({ files }) {
      const violations = [];
      const patterns = [
        /\bfunction\s+(?:now|jsonParse|createDbClient)\b/,
        /\b(?:const|let)\s+(?:now|jsonParse|createDbClient)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
        /\b(?:type|interface)\s+Db(?:Client|Statement)\b/,
        /\bnew\s+DatabaseSync\b/,
      ];
      for (const file of files) {
        if (file.path.startsWith('packages/shared/')) continue;
        if (file.path.endsWith('.test.ts') || file.path.endsWith('.test.mjs')) continue;
        for (const pattern of patterns) {
          const match = pattern.exec(file.text);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: lineOf(file.text, match.index ?? 0),
              message: `发现重复的共享工具实现「${match[0].trim()}」，请改为从 @viet/shared/server/db 导入`,
            });
            break;
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'app-import-boundaries',
    description: '各 app 只允许依赖约定的 @viet/* 包，禁止跨 app 相对导入',
    check({ files }) {
      const violations = [];
      for (const file of files) {
        if (!file.path.startsWith('apps/')) continue;
        const [, app] = file.path.split('/');
        const allowed = ALLOWED_WORKSPACE_DEPS[app];
        if (!allowed) continue;
        for (const { specifier, index } of importSpecifiers(file.text)) {
          const line = lineOf(file.text, index);
          if (specifier.startsWith('@viet/')) {
            const packageName = specifier.split('/').slice(0, 2).join('/');
            if (!allowed.includes(packageName)) {
              violations.push({
                rule: this.id,
                file: file.path,
                line,
                message: `apps/${app} 不得依赖 ${packageName}，允许：${allowed.join(', ')}`,
              });
            }
            continue;
          }
          if (!specifier.startsWith('.')) continue;
          const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file.path), specifier));
          if (!resolved.startsWith(`apps/${app}/`)) {
            violations.push({
              rule: this.id,
              file: file.path,
              line,
              message: `禁止跨 app 相对导入「${specifier}」，请改用包契约`,
            });
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'mobile-api-uses-contracts',
    description: 'apps/mobile-api 必须从 @viet/mobile-contracts 导入 DTO，不得本地重抄契约接口',
    check({ files }) {
      const violations = [];
      const mobileApiFiles = files.filter(
        (file) => file.path.startsWith('apps/mobile-api/src/') && file.path.endsWith('.ts') && !file.path.endsWith('.test.ts'),
      );
      if (mobileApiFiles.length === 0) return violations;
      const importsContracts = mobileApiFiles.some((file) =>
        importSpecifiers(file.text).some(
          ({ specifier }) => specifier === '@viet/mobile-contracts' || specifier.startsWith('@viet/mobile-contracts/'),
        ),
      );
      if (!importsContracts) {
        violations.push({
          rule: this.id,
          file: 'apps/mobile-api/src',
          line: 1,
          message: 'mobile-api 未从 @viet/mobile-contracts 导入任何 DTO 类型，契约没有参与编译',
        });
      }
      const declaration = new RegExp(`^\\s*(?:export\\s+)?(?:interface|type)\\s+(${CONTRACT_DTO_NAMES.join('|')})\\b`);
      for (const file of mobileApiFiles) {
        file.text.split('\n').forEach((line, index) => {
          const match = declaration.exec(line);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: `本地重抄契约类型「${match[1]}」，改为从 @viet/mobile-contracts/types 导入`,
            });
          }
        });
      }
      return violations;
    },
  },
  {
    id: 'web-content-reexport-only',
    description: 'apps/web/src/content 下除 live.ts 外的文件只能是 @viet/shared 的再导出，不得塞逻辑',
    check({ files }) {
      const violations = [];
      const reexport = /^export \* from '@viet\/shared\/[a-z-]+';$/;
      for (const file of files) {
        if (!file.path.startsWith('apps/web/src/content/') || !file.path.endsWith('.ts')) continue;
        if (file.path === 'apps/web/src/content/live.ts') continue;
        file.text.split('\n').forEach((line, index) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          if (!reexport.test(trimmed)) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: `内容兼容层只允许再导出 @viet/shared，发现「${trimmed.slice(0, 60)}」`,
            });
          }
        });
      }
      return violations;
    },
  },
  {
    id: 'web-practice-live-content',
    description: '练习链路（/practice、课次练习、句子练习）只能从 /api/content 实时读取内容，不得再引用静态内容常量',
    check({ files }) {
      const violations = [];
      const practiceFiles = new Set([
        'apps/web/src/pages/PracticePage.tsx',
        'apps/web/src/pages/LessonPracticePage.tsx',
        'apps/web/src/components/SentencePractice.tsx',
      ]);
      const forbidden = new Set([
        '../content/vocab',
        '../content/sentences',
        '../content/curriculum',
        '@viet/shared/vocab',
        '@viet/shared/sentences',
        '@viet/shared/curriculum',
      ]);
      const importPattern = /\bfrom\s*['"]([^'"]+)['"]/g;
      for (const file of files) {
        if (!practiceFiles.has(file.path)) continue;
        file.text.split('\n').forEach((line, index) => {
          for (const match of line.matchAll(importPattern)) {
            if (!forbidden.has(match[1])) continue;
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: `练习链路只能从 /api/content 实时读取内容，不得引用静态内容模块「${match[1]}」`,
            });
          }
        });
      }
      return violations;
    },
  },
  {
    id: 'test-scripts-use-glob',
    description: '各包 test 脚本必须传显式 glob（引号包住整串、由 Node 展开），不要传目录：Node 24 与 Node 26 行为不同',
    check({ rootDir }) {
      const violations = [];
      const globChars = /[*?[\]]/;
      const pkgFiles = [path.join(rootDir, 'package.json')];
      for (const dir of ['apps', 'packages']) {
        const base = path.join(rootDir, dir);
        if (!fs.existsSync(base)) continue;
        for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const file = path.join(base, entry.name, 'package.json');
          if (fs.existsSync(file)) pkgFiles.push(file);
        }
      }
      const report = (rel, line, message) => violations.push({ rule: this.id, file: rel, line, message });
      for (const file of pkgFiles) {
        const rel = path.relative(rootDir, file).split(path.sep).join('/');
        let pkg;
        try {
          pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch {
          continue;
        }
        for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
          if (typeof command !== 'string' || !command.includes('--test')) continue;
          const args = command.split(/\s+/).filter(Boolean);
          const index = args.indexOf('--test');
          if (index < 0) continue;
          for (const raw of args.slice(index + 1)) {
            const arg = raw.replace(/^['"]|['"]$/g, '');
            if (!arg || arg.startsWith('-')) continue;
            if (globChars.test(arg)) continue;
            report(rel, 1, `test 脚本「${name}」必须传显式 glob（如 "src/**/*.test.mjs"），不要传目录「${arg}」：Node 24 会报 Cannot find module，Node 26 却能跑通`);
          }
        }
      }
      const verifyFile = path.join(rootDir, 'scripts/verify.sh');
      if (fs.existsSync(verifyFile)) {
        fs.readFileSync(verifyFile, 'utf8').split('\n').forEach((line, index) => {
          const match = /node\s+(?:--import\s+\S+\s+)?--test\s+(.+)$/.exec(line.trim());
          if (!match) return;
          for (const raw of match[1].split(/\s+/)) {
            const arg = raw.replace(/^['"]|['"]$/g, '');
            if (!arg || arg.startsWith('-')) continue;
            if (globChars.test(arg)) continue;
            report('scripts/verify.sh', index + 1, `node --test 必须传显式 glob（如 "scripts/*.test.mjs"），不要传目录「${arg}」：Node 24 会报 Cannot find module，Node 26 却能跑通`);
          }
        });
      }
      return violations;
    },
  },
  {
    id: 'no-git-history-in-tests',
    description: '测试与脚本不得依赖 git 历史对象（CI 是浅克隆，fetch-depth 1）：需要历史样本就固化成 scripts/fixtures/ 夹具',
    check({ rootDir }) {
      const violations = [];
      const skip = new Set([
        'scripts/check-structure.mjs',
        'scripts/check-structure.test.mjs',
        // 会话隔离工具本身要读分支/合并状态（git log/merge-base 等）来管理 worktree，
        // 这是它们的功能而非「测试依赖历史对象」，故豁免。
        'scripts/session-guard.mjs',
        'scripts/session-start.mjs',
        'scripts/session-list.mjs',
        'scripts/session-clean.mjs',
      ]);
      const pattern = /\bgit\b[^\n]{0,60}?\b(show|log|cat-file|rev-list|blame|diff-tree)\b/;
      const walk = (dir) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
            walk(full);
            continue;
          }
          if (!/\.(mjs|cjs|js|ts|tsx)$/.test(entry.name)) continue;
          const rel = path.relative(rootDir, full).split(path.sep).join('/');
          if (skip.has(rel)) continue;
          fs.readFileSync(full, 'utf8').split('\n').forEach((line, index) => {
            if (!pattern.test(line)) return;
            violations.push({
              rule: this.id,
              file: rel,
              line: index + 1,
              message: `不得依赖 git 历史对象（CI 是浅克隆，fetch-depth 1）：${line.trim().slice(0, 80)}`,
            });
          });
        }
      };
      walk(path.join(rootDir, 'scripts'));
      walk(path.join(rootDir, 'apps'));
      walk(path.join(rootDir, 'packages'));
      return violations;
    },
  },
  {
    id: 'db-client-single-source',
    description: '禁止在 apps/、packages/、scripts/ 里直接 new DatabaseSync 或引入 node:sqlite，必须走 @viet/shared/server/db 的 createDbClient（它负责设置 busy_timeout）',
    check({ rootDir }) {
      const violations = [];
      const allowed = new Set([
        'packages/shared/src/server/db.ts',
        // 规则自身与它的反例夹具里会出现这些字面量
        'scripts/check-structure.mjs',
        'scripts/check-structure.test.mjs',
      ]);
      const pattern = /\bnew\s+DatabaseSync\b|from\s+['"]node:sqlite['"]|require\(\s*['"]node:sqlite['"]\s*\)/;
      const walk = (dir) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git' || entry.name === '.expo') continue;
            walk(full);
            continue;
          }
          if (!/\.(mjs|cjs|js|ts|tsx)$/.test(entry.name)) continue;
          const rel = path.relative(rootDir, full).split(path.sep).join('/');
          if (allowed.has(rel)) continue;
          const lines = fs.readFileSync(full, 'utf8').split('\n');
          for (let index = 0; index < lines.length; index += 1) {
            const line = lines[index];
            if (!pattern.test(line)) continue;
            violations.push({
              rule: this.id,
              file: rel,
              line: index + 1,
              message: `不得直接打开 SQLite（new DatabaseSync / node:sqlite），改用 @viet/shared/server/db 的 createDbClient：${line.trim().slice(0, 80)}`,
            });
            break; // 每个文件只报第一处，避免刷屏
          }
        }
      };
      walk(path.join(rootDir, 'scripts'));
      walk(path.join(rootDir, 'apps'));
      walk(path.join(rootDir, 'packages'));
      return violations;
    },
  },
  {
    id: 'feature-map-verification-entries',
    description: 'docs/feature-map/ 每个功能页必须有「验证入口」小节且其中引用的仓库路径真实存在；README.md 总入口必须存在',
    check({ rootDir }) {
      const violations = [];
      const mapDir = path.join(rootDir, 'docs', 'feature-map');
      if (!fs.existsSync(mapDir)) return violations;
      const entries = fs
        .readdirSync(mapDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => entry.name)
        .sort();
      if (!entries.includes('README.md')) {
        violations.push({
          rule: this.id,
          file: 'docs/feature-map/README.md',
          line: 1,
          message: '缺少功能地图总入口 README.md',
        });
      }
      for (const name of entries) {
        if (name === 'README.md') continue;
        const rel = `docs/feature-map/${name}`;
        const text = fs.readFileSync(path.join(mapDir, name), 'utf8');
        const section = verificationSectionOf(text);
        if (section === null) {
          violations.push({
            rule: this.id,
            file: rel,
            line: 1,
            message: '缺少「验证入口」小节（## 验证入口）',
          });
          continue;
        }
        for (const token of featureMapPathTokens(section)) {
          const normalized = path.posix.normalize(token);
          if (!fs.existsSync(path.join(rootDir, normalized))) {
            violations.push({
              rule: this.id,
              file: rel,
              line: 1,
              message: `验证入口引用的路径不存在「${token}」，请改成真实存在的脚本或文件`,
            });
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'mobile-no-rn-alert',
    description: '移动端禁止使用 react-native 的 Alert（RN Web 0.21 的 Alert.alert 是空实现，点了没反应），确认与提示弹窗统一用自绘的 ConfirmDialog',
    check({ files }) {
      const violations = [];
      const scopes = ['apps/mobile/src/', 'apps/mobile/app/'];
      const alertImport = /import\s*\{[^}]*\bAlert\b[^}]*\}\s*from\s*['"]react-native(?:-web)?['"]/;
      const alertCall = /\bAlert\.alert\s*\(/;
      for (const file of files) {
        if (!inScope(file.path, scopes)) continue;
        const lines = file.text.split('\n');
        for (let index = 0; index < lines.length; index += 1) {
          if (alertImport.test(lines[index]) || alertCall.test(lines[index])) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: '禁止使用 react-native 的 Alert（RN Web 空实现），改用自绘的 ConfirmDialog 组件',
            });
            break;
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'no-legacy-mobile-tables',
    description: '账号与进度已合并为 users / user_* 统一表，代码里禁止再出现旧版 mobile_* 表名',
    check({ files }) {
      const violations = [];
      const pattern =
        /\b(?:mobile_(?:users|refresh_tokens|cards|lesson_completion|lesson_scores)|Mobile(?:Users|RefreshTokens|Cards|LessonCompletion|LessonScores)Row)\b/;
      for (const file of files) {
        const lines = file.text.split('\n');
        for (let index = 0; index < lines.length; index += 1) {
          const match = pattern.exec(lines[index]);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: `发现旧版账号表名「${match[0]}」，账号与进度已合并到 users / user_* 表`,
            });
            break;
          }
        }
      }
      return violations;
    },
  },
  {
    id: 'no-console-in-ui',
    description: 'Web、管理后台与移动端代码禁止 console.log/debug/info 调试残留',
    check({ files }) {
      const violations = [];
      const scopes = ['apps/web/src/', 'apps/admin/src/', 'apps/mobile/src/', 'apps/mobile/app/'];
      const pattern = /\bconsole\.(log|debug|info)\b/;
      for (const file of files) {
        if (!inScope(file.path, scopes)) continue;
        file.text.split('\n').forEach((line, index) => {
          const match = pattern.exec(line);
          if (match) {
            violations.push({
              rule: this.id,
              file: file.path,
              line: index + 1,
              message: `发现调试输出 ${match[0]}`,
            });
          }
        });
      }
      return violations;
    },
  },
  {
    id: 'session-isolation-enforced',
    description: '每个 AI 会话必须用独立 worktree：verify.sh 必须接入 session-guard、四个 session 脚本必须齐备、CI 显式豁免、AGENTS.md 有会话隔离小节',
    check({ rootDir }) {
      const violations = [];
      const read = (rel) => {
        const full = path.join(rootDir, rel);
        return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
      };
      // 1) verify.sh 第一步必须调用会话隔离守卫（运行时 git 状态检查在那里面）
      const verify = read('scripts/verify.sh');
      if (verify !== null && !/session-guard\.mjs/.test(verify)) {
        violations.push({
          rule: this.id,
          file: 'scripts/verify.sh',
          line: 1,
          message: 'verify.sh 必须先运行 node scripts/session-guard.mjs，拦下「在 main 上带脏改动跑全量验证」',
        });
      }
      // 2) 四个会话隔离脚本必须存在
      for (const script of ['session-guard', 'session-start', 'session-list', 'session-clean']) {
        if (!fs.existsSync(path.join(rootDir, `scripts/${script}.mjs`))) {
          violations.push({
            rule: this.id,
            file: `scripts/${script}.mjs`,
            line: 1,
            message: '缺少会话隔离脚本，每个 AI 会话应能用 scripts/session-start.mjs 开独立 worktree',
          });
        }
      }
      // 3) CI workflow 必须显式设置豁免变量（CI checkout 是 detached HEAD，本就不触发守卫，但显式设置可自我说明）
      const ci = read('.github/workflows/ci.yml');
      if (ci !== null && !/VIET_ALLOW_SHARED_MAIN/.test(ci)) {
        violations.push({
          rule: this.id,
          file: '.github/workflows/ci.yml',
          line: 1,
          message: 'CI workflow 的 Verify 步骤必须显式设置 VIET_ALLOW_SHARED_MAIN=1 以明确豁免会话隔离守卫',
        });
      }
      // 4) AGENTS.md 必须记录「会话隔离」硬规则
      const agents = read('AGENTS.md');
      if (agents !== null && !/会话隔离/.test(agents)) {
        violations.push({
          rule: this.id,
          file: 'AGENTS.md',
          line: 1,
          message: 'AGENTS.md 必须包含「会话隔离」硬规则小节，说明每个 AI 会话先用 scripts/session-start.mjs 开独立 worktree',
        });
      }
      return violations;
    },
  },
];

export const RULE_IDS = RULES.map((rule) => rule.id);

export function checkRepo(rootDir) {
  const files = collectSourceFiles(rootDir);
  const violations = [];
  for (const rule of RULES) violations.push(...rule.check({ rootDir, files }));
  return { files, violations, rules: RULES.map((rule) => ({ id: rule.id, description: rule.description })) };
}

function main() {
  const rootDir = fileURLToPath(new URL('..', import.meta.url));
  const { files, violations } = checkRepo(rootDir);
  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(`${violation.file}:${violation.line} [${violation.rule}] ${violation.message}`);
    }
    console.error(`\n结构检查失败：${violations.length} 处违例（扫描 ${files.length} 个文件）`);
    process.exit(1);
  }
  for (const rule of RULES) {
    console.log(`  ok  ${rule.id}: ${rule.description}`);
  }
  console.log(`结构检查通过：${RULES.length} 条规则，${files.length} 个文件，0 违例`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
