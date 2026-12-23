/**
 * 数据库兼容性体检：用 apps/api/src/rows.ts 的行解析器逐表扫描全部数据行（账号与进度表两端已合并）。
 *
 * 用法：
 *   node scripts/check-db.mjs [数据库路径]
 *   node scripts/check-db.mjs --path /path/to/app.db
 *   VIET_DB_PATH=/path/to/app.db node scripts/check-db.mjs
 *   node scripts/check-db.mjs --in-place   # 直接只读打开原库，不复制
 *   node scripts/check-db.mjs --skip-schema-check   # 只逐行扫（最小夹具用）
 *
 * 默认先把数据库（连同 -wal / -shm 若存在）复制到临时目录，再以 readOnly 打开副本检查；
 * 源数据库只被字节读取，不会打开写入，也不会做任何迁移。--in-place 模式以 readOnly 打开原库。
 *
 * 结构校验（默认开启）：用源码建表 SQL（apps/api 与 apps/mobile-api 的 db.ts）推导每张表的
 * 必需列，对真实库逐表 SELECT 这些列；旧库缺列会在逐行扫描之前直接报红——逐行解析发现不了
 * 空表缺列（0 行 = 0 非法）。缺失的表单独列出并计数，不阻断逐行扫描（允许部分库 / 最小夹具）。
 * 退出码：0 全部合法；1 存在非法行或结构问题；2 数据库不存在或无法打开。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';
import { buildSchemaTables } from './lib-db-schema.mjs';
import * as apiRows from '../apps/api/src/rows.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAX_PRINTED_ISSUES = 200;

function parseArgs(argv) {
  let dbPath = null;
  let inPlace = false;
  let skipSchemaCheck = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--in-place') {
      inPlace = true;
    } else if (arg === '--path') {
      dbPath = argv[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith('--path=')) {
      dbPath = arg.slice('--path='.length);
    } else if (arg === '--skip-schema-check') {
      skipSchemaCheck = true;
    } else if (!arg.startsWith('-')) {
      dbPath = arg;
    }
  }
  return {
    dbPath: dbPath ?? process.env.VIET_DB_PATH ?? path.join(ROOT, 'apps/api/data/app.db'),
    inPlace,
    skipSchemaCheck,
  };
}

const key = (row, ...fields) => fields.map((field) => String(row[field] ?? '?')).join('/');

const TABLE_CHECKS = [
  { table: 'units', parse: apiRows.parseUnitRow, key: (row) => key(row, 'id') },
  { table: 'lessons', parse: apiRows.parseLessonRow, key: (row) => key(row, 'id') },
  { table: 'vocab', parse: apiRows.parseVocabRow, key: (row) => key(row, 'id') },
  { table: 'sentences', parse: apiRows.parseSentenceRow, key: (row) => key(row, 'id') },
  { table: 'pronunciation', parse: apiRows.parsePronunciationRow, key: (row) => key(row, 'key') },
  { table: 'config', parse: apiRows.parseConfigRow, key: (row) => key(row, 'key') },
  { table: 'audio_assets', parse: apiRows.parseAudioAssetRow, key: (row) => key(row, 'id') },
  { table: 'users', parse: apiRows.parseUserRow, key: (row) => key(row, 'id') },
  { table: 'user_sessions', parse: apiRows.parseUserSessionRow, key: (row) => key(row, 'token') },
  {
    table: 'user_lesson_completions',
    parse: apiRows.parseCompletionWithTimeRow,
    key: (row) => key(row, 'user_id', 'lesson_id'),
  },
  { table: 'user_scores', parse: apiRows.parseScoreRow, key: (row) => key(row, 'user_id', 'lesson_id') },
  { table: 'user_cards', parse: apiRows.parseCardRow, key: (row) => key(row, 'user_id', 'kind', 'item_id') },
  { table: 'admin_users', parse: apiRows.parseAdminUserRow, key: (row) => key(row, 'username') },
  { table: 'admin_sessions', parse: apiRows.parseAdminSessionRow, key: (row) => key(row, 'token') },
  {
    table: 'translate_cache',
    parse: apiRows.parseTranslateCacheRow,
    key: (row) => key(row, 'source_lang', 'target_lang', 'source_text'),
  },
  { table: 'user_refresh_tokens', parse: apiRows.parseUserRefreshTokenRow, key: (row) => key(row, 'id') },
];

function prepareDatabase(sourcePath, inPlace) {
  const resolved = path.resolve(sourcePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`数据库文件不存在：${resolved}`);
  }
  fs.accessSync(resolved, fs.constants.R_OK);
  if (inPlace) {
    return { db: createDbClient(resolved, { readOnly: true }), path: resolved, cleanup: () => {} };
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-db-check-'));
  for (const suffix of ['', '-wal', '-shm']) {
    const from = resolved + suffix;
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(tempDir, `app.db${suffix}`));
  }
  const copyPath = path.join(tempDir, 'app.db');
  const db = createDbClient(copyPath, { readOnly: true });
  return {
    db,
    path: copyPath,
    cleanup: () => {
      try {
        db.close();
      } catch {
        // 已经关闭
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

export function checkDatabase(sourcePath, { inPlace = false, log = console.log, requiredColumns = null, skipSchemaCheck = false } = {}) {
  const { db, path: openedPath, cleanup } = prepareDatabase(sourcePath, inPlace);
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((row) => String(row.name));
    const checks = new Map(TABLE_CHECKS.map((check) => [check.table, check]));
    const tableSet = new Set(tables);
    // 默认按源码建表 SQL 推导必需列；调用方（如单测）可显式传入。
    const expected = requiredColumns ?? Object.fromEntries(
      buildSchemaTables(ROOT).map((table) => [table.name, table.columns.map((column) => column.name)]),
    );

    // 结构校验：逐行解析在空表上发现不了「缺列」（0 行 = 0 非法，照样 PASSED）。
    // 缺列 = 致命（报红，逐行扫描没必要继续）；缺表 = 单独报告并跳过该表（允许部分库 / 最小夹具）。
    const schemaIssues = [];
    const missingTables = [];
    if (!skipSchemaCheck) {
      for (const [table, columns] of Object.entries(expected)) {
        if (!tableSet.has(table)) {
          missingTables.push(table);
          continue;
        }
        const quoted = `"${table.replace(/"/g, '""')}"`;
        try {
          db.prepare(`SELECT ${columns.map((column) => `"${column}"`).join(', ')} FROM ${quoted} LIMIT 1`).get();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          schemaIssues.push({ table, column: '(结构)', message: `${message}（需要列：${columns.join(', ')}）` });
        }
      }
    }
    if (schemaIssues.length > 0) {
      log(`数据库：${openedPath}${inPlace ? '（原库只读打开）' : '（临时副本，源库只读复制、未打开写入）'}`);
      log(`表数量：${tables.length}`);
      if (missingTables.length > 0) log(`缺少表 ${missingTables.length} 张：${missingTables.join('、')}`);
      log('');
      log('结构问题清单：');
      for (const issue of schemaIssues) {
        log(`  [表] ${issue.table}  [列] ${issue.column}  ${issue.message}`);
      }
      log('');
      log(`DB CHECK FAILED（结构问题 ${schemaIssues.length} 处）`);
      log('旧库缺列不会自动迁移：先复制一份副本，用 node scripts/migrate-accounts.mjs --db <副本路径> 演练后再处理。');
      return { ok: false, tables: tables.length, totalRows: 0, issues: [], schemaIssues, missingTables, rowsPerTable: [] };
    }

    const issues = [];
    const rowsPerTable = [];
    let uncoveredTables = 0;
    let totalRows = 0;

    for (const table of tables) {
      const rows = db.prepare(`SELECT * FROM "${table}"`).all();
      totalRows += rows.length;
      const check = checks.get(table);
      if (!check) {
        uncoveredTables += 1;
        rowsPerTable.push({ table, rows: rows.length, invalid: null });
        continue;
      }
      let invalid = 0;
      for (const raw of rows) {
        try {
          check.parse(raw);
        } catch (error) {
          invalid += 1;
          const record = raw;
          const issue = error && error.name === 'RowParseError' ? error.issue : null;
          issues.push({
            table,
            pk: check.key(record),
            field: issue?.field ?? '(整行)',
            actual: issue?.actual ?? '-',
            expected: issue?.expected ?? '-',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      rowsPerTable.push({ table, rows: rows.length, invalid });
    }

    log(`数据库：${openedPath}${inPlace ? '（原库只读打开）' : '（临时副本，源库只读复制、未打开写入）'}`);
    log(`表数量：${tables.length}（其中 ${uncoveredTables} 张表没有解析器，仅统计行数）`);
    if (missingTables.length > 0) log(`缺少表 ${missingTables.length} 张（已跳过列校验与逐行扫描）：${missingTables.join('、')}`);
    log('');
    for (const item of rowsPerTable) {
      const invalidText = item.invalid === null ? '未覆盖校验' : `非法 ${item.invalid}`;
      log(`  ${item.table.padEnd(26)} 行数 ${String(item.rows).padStart(6)}  ${invalidText}`);
    }
    log('');
    if (issues.length > 0) {
      log(`非法行清单（共 ${issues.length} 条${issues.length > MAX_PRINTED_ISSUES ? `，下面只列前 ${MAX_PRINTED_ISSUES} 条` : ''}）：`);
      for (const issue of issues.slice(0, MAX_PRINTED_ISSUES)) {
        log(
          `  [表] ${issue.table}  [主键] ${issue.pk}  [字段] ${issue.field}  [实际值] ${issue.actual}  [期望] ${issue.expected}`,
        );
        log(`       ${issue.message}`);
      }
      log('');
      log(`总行数：${totalRows}，非法行：${issues.length}`);
      log(`DB CHECK FAILED（非法行 ${issues.length} 处）`);
      return { ok: false, tables: tables.length, totalRows, issues, schemaIssues: [], missingTables, rowsPerTable };
    }
    log(`总行数：${totalRows}，非法行：0`);
    log('DB CHECK PASSED');
    return { ok: true, tables: tables.length, totalRows, issues: [], schemaIssues: [], missingTables, rowsPerTable };
  } finally {
    cleanup();
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isCli) {
  const { dbPath, inPlace, skipSchemaCheck } = parseArgs(process.argv.slice(2));
  try {
    const result = checkDatabase(dbPath, { inPlace, skipSchemaCheck });
    process.exit(result.ok ? 0 : 1);
  } catch (error) {
    console.error(`DB CHECK FAILED：${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
}
