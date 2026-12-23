import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  ROOT,
  freePort,
  removeTempDir,
  startProcess,
  stopAll,
  tempDir,
  waitForHttp,
} from './lib.mjs';

const run = promisify(execFile);
import { createSiteServer, findChrome } from './lib-browser.mjs';

function completeDom(stdout) {
  return /^\s*(?:<!doctype\s+html[^>]*>)?[\s\S]*<html[\s>]/i.test(stdout)
    && /<\/html>\s*$/i.test(stdout)
    && !/\bERR_[A-Z0-9_]+\b/.test(stdout);
}

export async function dumpDom(chrome, url, profileDir, options = {}) {
  const attempts = options.attempts ?? 3;
  const runner = options.runner ?? run;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let stdout = '';
    let stderr = '';
    let cause;
    try {
      const result = await runner(
        chrome,
        [
          '--headless=new',
          '--disable-gpu',
          ...(process.env.CI ? ['--no-sandbox'] : []),
          '--no-first-run',
          '--no-default-browser-check',
          `--user-data-dir=${profileDir}-${attempt}`,
          '--virtual-time-budget=8000',
          '--dump-dom',
          url,
        ],
        { timeout: 60_000, maxBuffer: 32 * 1024 * 1024 },
      );
      stdout = result.stdout;
      stderr = result.stderr;
    } catch (error) {
      stdout = error.stdout ?? '';
      stderr = error.stderr ?? '';
      cause = error;
    }
    if (completeDom(stdout)) return stdout;
    lastError = new Error(
      `Chrome 未输出完整 DOM（第 ${attempt}/${attempts} 次，${url}）：${stdout.slice(-300) || '(stdout 为空)'}\n${stderr.slice(-1000)}`,
      { cause },
    );
    if (attempt < attempts) {
      console.warn(`  retry ${attempt}/${attempts - 1}  ${url}：Chrome 未输出完整 DOM`);
      await sleep(250 * attempt);
    }
  }
  throw lastError;
}

function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function main() {
  const chrome = findChrome();
  const dataDir = tempDir('smoke-web');
  const tmp = tempDir('smoke-web-chrome');
  const apiPort = await freePort();
  const sitePort = await freePort();
  const api = startProcess('api', process.execPath, ['apps/api/dist/index.js'], {
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(apiPort), ADMIN_PASSWORD: 'smoke-admin-pass-123', TRUST_PROXY: 'false' },
  });
  const site = createSiteServer(apiPort, ROOT);
  await new Promise((resolve) => site.listen(sitePort, '127.0.0.1', resolve));

  try {
    await waitForHttp(`http://127.0.0.1:${apiPort}/api/config`, { proc: api, label: 'api' });
    const content = await (await fetch(`http://127.0.0.1:${apiPort}/api/content`)).json();
    const firstUnitTitle = content.units[0].title;
    const firstLessonTitle = content.lessons[0].title;

    const webDom = await dumpDom(chrome, `http://127.0.0.1:${sitePort}/`, path.join(tmp, 'web-profile'));
    const webText = visibleText(webDom);
    assert.ok(!webText.includes('正在加载学习内容'), `web 首页卡在加载态：${webText.slice(0, 200)}`);
    assert.ok(webText.includes('越语学堂'), 'web 首页未渲染品牌标题');
    assert.ok(webDom.includes('class="guest-dock'), 'web 访客首页应展示第一课入口');
    assert.ok(webDom.includes('href="/review"'), 'web 首页未渲染复习入口');
    assert.ok(webDom.includes('class="tone-key'), 'web 首页未渲染六声调试听');
    assert.ok(webText.includes(firstUnitTitle), `web 首页未渲染来自 API 的单元标题「${firstUnitTitle}」`);
    assert.ok(webText.includes(firstLessonTitle), `web 首页未渲染来自 API 的课次标题「${firstLessonTitle}」`);
    console.log(`  ok  web 首页真实渲染（live API 内容：${firstUnitTitle} / ${firstLessonTitle}）`);

    const adminDom = await dumpDom(chrome, `http://127.0.0.1:${sitePort}/admin/#/admin/login`, path.join(tmp, 'admin-profile'));
    const adminText = visibleText(adminDom);
    assert.ok(adminText.includes('越语学堂 · 内容中后台'), `admin 登录页未渲染：${adminText.slice(0, 200)}`);
    console.log('  ok  admin 登录页真实渲染');
  } finally {
    stopAll([api]);
    await new Promise((resolve) => site.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 200));
    removeTempDir(dataDir);
    removeTempDir(tmp);
  }
  console.log('web smoke 通过');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
