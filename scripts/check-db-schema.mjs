#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkDbSchema } from './lib-db-schema.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

function main() {
  const report = checkDbSchema(ROOT);
  if (report.ok) {
    console.log(`数据库类型一致性检查通过：${report.message}`);
    return;
  }
  console.error(`数据库类型一致性检查失败：${report.message}`);
  if (report.expected && report.actual !== null) {
    const expectedLines = report.expected.split('\n');
    const actualLines = report.actual.split('\n');
    const start = Math.max((report.diffLine ?? 1) - 1, 0);
    const end = Math.min(expectedLines.length, start + 6);
    for (let index = start; index < end; index += 1) {
      console.error(`  期望：${expectedLines[index] ?? ''}`);
      console.error(`  实际：${actualLines[index] ?? ''}`);
    }
  }
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
