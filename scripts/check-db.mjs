/**
 * 数据库兼容性体检：用 apps/api/src/rows.ts 与 apps/mobile-api/src/rows.ts 的行解析器逐表扫描全部数据行。
 *
 * 用法：
 *   node scripts/check-db.mjs [数据库路径]
 *   node scripts/check-db.mjs --path /path/to/app.db
 *   VIET_DB_PATH=/path/to/app.db node scripts/check-db.mjs
 *   node scripts/check-db.mjs --in-place   # 直接只读打开原库，不复制
 *
 * 默认先把数据库（连同 -wal / -shm 若存在）复制到临时目录，再以 readOnly 打开副本检查；
 * 源数据库只被字节读取，不会打开写入，也不会做任何迁移。--in-place 模式以 readOnly 打开原库。
 * 退出码：0 全部合法；1 存在非法行；2 数据库不存在或无法打开。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as apiRows from '../apps/api/src/rows.ts';
import * as mobileRows from '../apps/mobile-api/src/rows.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAX_PRINTED_ISSUES = 200;

function parseArgs(argv) {
  let dbPath = null;
  let inPlace = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--in-place') {
      inPlace = true;
    } else if (arg === '--path') {
      dbPath = argv[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith('--path=')) {
      dbPath = arg.slice('--path='.length);
    } else if (!arg.startsWith('-')) {
      dbPath = arg;
    }
  }
  return {
    dbPath: dbPath ?? process.env.VIET_DB_PATH ?? path.join(ROOT, 'apps/api/data/app.db'),
    inPlace,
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
  { table: 'mobile_users', parse: mobileRows.parseMobileUserRow, key: (row) => key(row, 'id') },
  {
    table: 'mobile_refresh_tokens',
    parse: mobileRows.parseMobileRefreshTokenRow,
    key: (row) => key(row, 'id'),
  },
  {
    table: 'mobile_lesson_completion',
    parse: mobileRows.parseMobileCompletionRow,
    key: (row) => key(row, 'user_id', 'lesson_id'),
  },
  {
    table: 'mobile_lesson_scores',
    parse: mobileRows.parseMobileScoreRow,
    key: (row) => key(row, 'user_id', 'lesson_id'),
  },
  {
    table: 'mobile_cards',
    parse: mobileRows.parseMobileCardRow,
    key: (row) => key(row, 'user_id', 'kind', 'item_id'),
  },
];

function prepareDatabase(sourcePath, inPlace) {
  const resolved = path.resolve(sourcePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`数据库文件不存在：${resolved}`);
  }
  fs.accessSync(resolved, fs.constants.R_OK);
  if (inPlace) {
    return { db: new DatabaseSync(resolved, { readOnly: true }), path: resolved, cleanup: () => {} };
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viet-db-check-'));
  for (const suffix of ['', '-wal', '-shm']) {
    const from = resolved + suffix;
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(tempDir, `app.db${suffix}`));
  }
  const copyPath = path.join(tempDir, 'app.db');
  const db = new DatabaseSync(copyPath, { readOnly: true });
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

export function checkDatabase(sourcePath, { inPlace = false, log = console.log } = {}) {
  const { db, path: openedPath, cleanup } = prepareDatabase(sourcePath, inPlace);
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((row) => String(row.name));
    const checks = new Map(TABLE_CHECKS.map((check) => [check.table, check]));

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
      return { ok: false, tables: tables.length, totalRows, issues, rowsPerTable };
    }
    log(`总行数：${totalRows}，非法行：0`);
    log('DB CHECK PASSED');
    return { ok: true, tables: tables.length, totalRows, issues: [], rowsPerTable };
  } finally {
    cleanup();
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isCli) {
  const { dbPath, inPlace } = parseArgs(process.argv.slice(2));
  try {
    const result = checkDatabase(dbPath, { inPlace });
    process.exit(result.ok ? 0 : 1);
  } catch (error) {
    console.error(`DB CHECK FAILED：${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
}
