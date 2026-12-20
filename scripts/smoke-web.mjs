import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error(`未找到 Chrome，可通过 CHROME_BIN 指定路径。尝试过：${candidates.join(', ')}`);
  return found;
}

function createSiteServer(apiPort) {
  const webDist = path.join(ROOT, 'apps/web/dist');
  const adminDist = path.join(ROOT, 'apps/admin/dist');
  for (const dist of [webDist, adminDist]) {
    if (!fs.existsSync(path.join(dist, 'index.html'))) {
      throw new Error(`缺少构建产物：${dist}/index.html，请先运行 npm run build`);
    }
  }
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      const proxy = http.request(
        { host: '127.0.0.1', port: apiPort, path: url.pathname + url.search, method: req.method, headers: req.headers },
        (upstream) => {
          res.writeHead(upstream.statusCode ?? 502, upstream.headers);
          upstream.pipe(res);
        },
      );
      proxy.on('error', () => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'api unavailable' }));
      });
      req.pipe(proxy);
      return;
    }

    const isAdmin = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
    const baseDir = isAdmin ? adminDist : webDist;
    const relative = isAdmin ? url.pathname.replace(/^\/admin\/?/, '') : url.pathname.replace(/^\//, '');
    let filePath = path.join(baseDir, relative || 'index.html');
    if (!filePath.startsWith(baseDir)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(baseDir, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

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
  const site = createSiteServer(apiPort);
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
    assert.ok(webText.includes('今日复习'), 'web 首页未渲染今日复习区');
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
