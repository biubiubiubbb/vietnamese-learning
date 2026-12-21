#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSchemaTables, renderSchemaTypes, SCHEMA_TYPES_REL } from './lib-db-schema.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

function main() {
  const tables = buildSchemaTables(ROOT);
  const text = renderSchemaTypes(tables);
  const target = path.join(ROOT, SCHEMA_TYPES_REL);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  const columnCount = tables.reduce((sum, table) => sum + table.columns.length, 0);
  console.log(`已生成 ${SCHEMA_TYPES_REL}：${tables.length} 张表，${columnCount} 列`);
  console.log(`来源：apps/api/src/db.ts 与 apps/mobile-api/src/db.ts 的建表 SQL`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
