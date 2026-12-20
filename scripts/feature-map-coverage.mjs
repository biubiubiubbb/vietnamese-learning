#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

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

function titleOf(text, fallback) {
  const match = /^#\s+(.+)$/m.exec(text);
  return match ? match[1].trim() : fallback;
}

/**
 * 统计功能地图页：有可执行验证入口 = 存在「验证入口」小节、标了「自动验证：有」且小节里有反引号命令。
 */
export function featureMapCoverage(rootDir = DEFAULT_ROOT) {
  const mapDir = path.join(rootDir, 'docs', 'feature-map');
  if (!fs.existsSync(mapDir)) {
    return null;
  }
  const names = fs
    .readdirSync(mapDir)
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort();
  const pages = names.map((name) => {
    const text = fs.readFileSync(path.join(mapDir, name), 'utf8');
    const section = verificationSectionOf(text);
    const markedAuto = section !== null && /自动验证[：:]\s*有/.test(section);
    const hasCommand = section !== null && /`[^`\n]+`/.test(section);
    return {
      slug: name.replace(/\.md$/, ''),
      title: titleOf(text, name),
      auto: markedAuto && hasCommand,
    };
  });
  const verified = pages.filter((page) => page.auto);
  const unverified = pages.filter((page) => !page.auto);
  const total = pages.length;
  return {
    pages,
    verified,
    unverified,
    total,
    verifiedCount: verified.length,
    unverifiedCount: unverified.length,
    percent: total === 0 ? 0 : Math.round((verified.length / total) * 100),
  };
}

export function formatCoverage(report) {
  if (!report) return '未找到 docs/feature-map/ 目录，无法统计功能地图覆盖率';
  const lines = [];
  lines.push(`功能地图自动验证覆盖率：${report.verifiedCount}/${report.total}（${report.percent}%）`);
  lines.push(
    `  有自动验证（${report.verifiedCount}）：${report.verified.length > 0 ? report.verified.map((page) => `${page.slug}（${page.title}）`).join('、') : '无'}`,
  );
  lines.push(
    `  待验证（${report.unverifiedCount}）：${report.unverified.length > 0 ? report.unverified.map((page) => `${page.slug}（${page.title}）`).join('、') : '无'}`,
  );
  return lines.join('\n');
}

function main() {
  const report = featureMapCoverage(DEFAULT_ROOT);
  console.log(formatCoverage(report));
  if (!report) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
