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
  mobile: ['@viet/mobile-contracts'],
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
