import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';

/** 建表 SQL 的来源文件：api 与 mobile-api 各有一份 db.exec(`...`)。 */
export const SCHEMA_SOURCES = ['apps/api/src/db.ts', 'apps/mobile-api/src/db.ts'];
export const SCHEMA_TYPES_REL = 'packages/shared/src/server/db-schema.ts';
export const GENERATE_COMMAND = 'node scripts/gen-db-types.mjs';

export function extractExecSql(root, rel) {
  const filePath = path.join(root, rel);
  if (!fs.existsSync(filePath)) throw new Error(`找不到 schema 来源文件：${rel}`);
  const source = fs.readFileSync(filePath, 'utf8');
  const match = /db\.exec\(`([\s\S]*?)`\)/.exec(source);
  if (!match) throw new Error(`在 ${rel} 中找不到 db.exec(\`...\`) 建表 SQL`);
  if (match[1].includes('${')) throw new Error(`${rel} 的建表 SQL 含模板插值，无法静态推导 schema`);
  return match[1];
}

/** admin_users → AdminUsersRow；mobile_cards → MobileCardsRow。 */
export function tableNameToTypeName(table) {
  return (
    table
      .split('_')
      .filter(Boolean)
      .map((part) => `${part[0].toUpperCase()}${part.slice(1)}`)
      .join('') + 'Row'
  );
}

function tsTypeFor(column) {
  const declared = String(column.type ?? '').toUpperCase();
  let base = 'string';
  if (declared.includes('INT') || declared.includes('REAL') || declared.includes('FLOA') || declared.includes('DOUB') || declared.includes('NUM')) {
    base = 'number';
  } else if (declared.includes('BLOB')) {
    base = 'Uint8Array';
  }
  // 主键列（含 INTEGER PRIMARY KEY 与 TEXT PRIMARY KEY）语义上不可为空
  const nullable = Number(column.notnull) === 0 && Number(column.pk) === 0;
  return nullable ? `${base} | null` : base;
}

/** 用两份建表 SQL 建一个临时 SQLite 库，读出全部表的列定义，用完即删。 */
export function buildSchemaTables(root) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-db-schema-'));
  const dbPath = path.join(tempDir, 'app.db');
  const db = createDbClient(dbPath);
  try {
    for (const rel of SCHEMA_SOURCES) {
      db.exec(extractExecSql(root, rel));
    }
    const tableNames = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((row) => String(row.name));
    return tableNames.map((name) => {
      const quoted = `"${name.replace(/"/g, '""')}"`;
      const columns = db
        .prepare(`PRAGMA table_info(${quoted})`)
        .all()
        .map((column) => ({
          name: String(column.name),
          tsType: tsTypeFor(column),
        }));
      return { name, typeName: tableNameToTypeName(name), columns };
    });
  } finally {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

export function renderSchemaTypes(tables) {
  const lines = [
    '// 本文件由 scripts/gen-db-types.mjs 自动生成，请勿手改。',
    `// 生成命令：${GENERATE_COMMAND}`,
    `// schema 来源：${SCHEMA_SOURCES.join(' 与 ')} 的建表 SQL（临时 SQLite 库的 sqlite_master + pragma table_info）。`,
    '// 覆盖 api 与 mobile-api 共用的全部表（含 mobile_*）。',
    '',
  ];
  for (const table of tables) {
    lines.push(`/** 表 \`${table.name}\` 的行类型（snake_case 列名与类型一一对应）。 */`);
    lines.push(`export interface ${table.typeName} {`);
    for (const column of table.columns) {
      lines.push(`  ${column.name}: ${column.tsType};`);
    }
    lines.push('}');
    lines.push('');
  }
  lines.push('/** 表名 → 行类型的映射。 */');
  lines.push('export interface DbTableRows {');
  for (const table of tables) {
    lines.push(`  ${table.name}: ${table.typeName};`);
  }
  lines.push('}');
  lines.push('');
  lines.push('export type DbTableName = keyof DbTableRows;');
  lines.push('');
  return lines.join('\n');
}

export function generateDbSchemaTypes(root) {
  return renderSchemaTypes(buildSchemaTables(root));
}

/** 重新生成并与仓库里的类型文件比对；schema 变了但没重新生成就返回 ok=false。 */
export function checkDbSchema(root) {
  const target = path.join(root, SCHEMA_TYPES_REL);
  let expected;
  try {
    expected = generateDbSchemaTypes(root);
  } catch (error) {
    return { ok: false, message: `无法从代码 schema 生成类型：${error.message}` };
  }
  if (!fs.existsSync(target)) {
    return {
      ok: false,
      message: `缺少数据库类型文件 ${SCHEMA_TYPES_REL}。请运行：${GENERATE_COMMAND}`,
      expected,
      actual: null,
    };
  }
  const actual = fs.readFileSync(target, 'utf8');
  if (actual === expected) {
    return { ok: true, message: `${SCHEMA_TYPES_REL} 与 schema 一致`, expected, actual };
  }
  const expectedLines = expected.split('\n');
  const actualLines = actual.split('\n');
  const max = Math.max(expectedLines.length, actualLines.length);
  let diffLine = 0;
  for (let index = 0; index < max; index += 1) {
    if (expectedLines[index] !== actualLines[index]) {
      diffLine = index + 1;
      break;
    }
  }
  return {
    ok: false,
    message: `${SCHEMA_TYPES_REL} 与当前 schema 不一致（从第 ${diffLine} 行开始不同）。请运行：${GENERATE_COMMAND}`,
    expected,
    actual,
    diffLine,
  };
}
