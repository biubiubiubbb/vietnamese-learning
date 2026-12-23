import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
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

async function dumpDom(chrome, url, profileDir) {
  const { stdout } = await run(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      ...(process.env.CI ? ['--no-sandbox'] : []),
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${profileDir}`,
      '--virtual-time-budget=8000',
      '--dump-dom',
      url,
    ],
    { timeout: 60_000, maxBuffer: 32 * 1024 * 1024 },
  );
  return stdout;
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

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
