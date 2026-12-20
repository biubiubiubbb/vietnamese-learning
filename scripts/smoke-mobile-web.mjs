import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT, freePort, removeTempDir, startProcess, stopAll, tempDir, waitForHttp } from './lib.mjs';
import { Cdp, Page, findChrome, launchChrome } from './lib-browser.mjs';

const ADMIN_PASSWORD = 'smoke-admin-pass-123';
const USER_PASSWORD = 'Passw0rd123';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2',
};

async function check(label, fn) {
  try {
    const detail = await fn();
    console.log(`  ok  ${label}${detail ? `（${detail}）` : ''}`);
  } catch (error) {
    console.error(`  FAIL ${label}`);
    throw error;
  }
}

function createStaticServer(distDir) {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    let filePath = path.join(distDir, relative || 'index.html');
    if (!filePath.startsWith(distDir)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

async function clickByText(page, text, { exact = false, clickableOnly = false } = {}) {
  const selector = clickableOnly
    ? '[role="tab"], [role="button"], [role="link"], a, button'
    : 'a, button, [role="button"], [role="tab"], [role="link"], div';
  const clicked = await page.evaluate(`(() => {
    const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const matches = nodes.filter((node) => {
      const value = (node.textContent || '').trim();
      return ${exact ? `value === ${JSON.stringify(text)}` : `value.includes(${JSON.stringify(text)})`};
    });
    if (matches.length === 0) return false;
    const deepest = matches.filter((node) => !matches.some((other) => other !== node && node.contains(other)));
    const target = deepest[deepest.length - 1] ?? matches[matches.length - 1];
    target.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`找不到含文本「${text}」的可点击元素`);
}

async function clickTab(page, label) {
  // tab 栏元素可能在 role="tab" 或 link 上；先找可点击角色里精确文本匹配的节点
  const clicked = await page.evaluate(`(() => {
    const tabs = [...document.querySelectorAll('[role="tab"], a, [role="button"], [role="link"]')];
    const match = tabs.find((node) => (node.textContent || '').trim() === ${JSON.stringify(label)});
    if (!match) return false;
    match.click();
    return true;
  })()`);
  if (!clicked) await clickByText(page, label, { exact: true });
}

async function main() {
  const dataDir = tempDir('smoke-mobile-web');
  const chromeDir = tempDir('smoke-mobile-web-chrome');
  const exportDir = tempDir('smoke-mobile-web-dist');
  const apiPort = await freePort();
  const mobilePort = await freePort();
  const sitePort = await freePort();
  const chromePort = await freePort();
  const siteBase = `http://127.0.0.1:${sitePort}`;
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const mobileBase = `http://127.0.0.1:${mobilePort}`;

  console.log('构建移动端 web 产物（expo export --platform web）');
  const exportResult = spawnSync(
    'npx',
    ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', exportDir],
    {
      cwd: path.join(ROOT, 'apps/mobile'),
      env: { ...process.env, EXPO_PUBLIC_API_URL: mobileBase },
      encoding: 'utf8',
      timeout: 180_000,
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  if (exportResult.status !== 0) {
    console.error(exportResult.stdout?.slice(-2000));
    console.error(exportResult.stderr?.slice(-2000));
    throw new Error(`expo export 失败（exit=${exportResult.status}）`);
  }
  if (!fs.existsSync(path.join(exportDir, 'index.html'))) {
    throw new Error('expo export 后缺少 index.html');
  }

  const api = startProcess('api', process.execPath, ['apps/api/dist/index.js'], {
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(apiPort),
      ADMIN_PASSWORD,
      TRUST_PROXY: 'false',
      COOKIE_SECURE: '0',
    },
  });
  const mobile = startProcess('mobile-api', process.execPath, ['apps/mobile-api/dist/index.js'], {
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      PORT: String(mobilePort),
      JWT_SECRET: 'smoke-mobile-web-secret',
      NODE_ENV: 'test',
      CORS_ORIGINS: siteBase,
    },
  });
  const site = createStaticServer(exportDir);
  await new Promise((resolve) => site.listen(sitePort, '127.0.0.1', resolve));
  let chrome;
  let cdp;
  let page;
  try {
    await waitForHttp(`${apiBase}/api/config`, { proc: api, label: 'api' });
    await waitForHttp(`${mobileBase}/api/v1/auth/login`, { proc: mobile, label: 'mobile-api' });
    const content = await (await fetch(`${apiBase}/api/content`)).json();
    const firstUnit = content.units[0];
    const firstLesson = content.lessons.find((lesson) => lesson.unitId === firstUnit.id) ?? content.lessons[0];
    const firstTone = content.pronunciation.tones[0];

    chrome = await launchChrome({ chromePath: findChrome(), userDataDir: chromeDir, port: chromePort });
    cdp = await Cdp.connect(chrome.wsUrl);
    page = await Page.create(cdp);

    console.log('移动端 web 页面（无头 Chrome）');
    await check('未登录访问首页重定向到登录页', async () => {
      await page.navigate(`${siteBase}/`);
      await page.waitFor('document.body.innerText.includes("欢迎回来")', { label: '登录页渲染', timeoutMs: 30_000 });
      const text = await page.text();
      assert.ok(text.includes('越语学堂'), '登录页应显示品牌名');
      assert.ok(text.includes('出发学习'), '登录页应显示登录按钮');
      return '欢迎回来';
    });

    await check('注册新账号并进入首页（含发音热身 tone.example.vi）', async () => {
      await clickByText(page, '还没有账号？去注册');
      await page.waitFor('document.body.innerText.includes("新同学，欢迎你")', { label: '注册页渲染' });
      await page.typeInto('input[placeholder="3-32 位字母、数字或下划线"]', 'smoke_mobile_web');
      await page.typeInto('input[placeholder="至少 8 位字符"]', USER_PASSWORD);
      await page.typeInto('input[placeholder="给自己起个学习昵称"]', '网页同学');
      await clickByText(page, '创建账号，开始闯关');
      await page.waitFor('document.body.innerText.includes("你好，网页同学")', { label: '注册后进入首页', timeoutMs: 30_000 });
      const text = await page.text();
      assert.ok(text.includes('今日待复习'), '首页应有今日待复习区块');
      assert.ok(text.includes('继续学习'), '首页应有继续学习卡片');
      assert.ok(text.includes(firstUnit.title), `首页应显示当前单元「${firstUnit.title}」`);
      assert.ok(text.includes(`第 ${firstLesson.order} 课 · ${firstLesson.title}`), '首页应显示当前课次');

      // 发音热身回归：必须显示 tone.example.vi / zh，而不是兜底文案「Xin chào」
      assert.ok(text.includes(`发音热身 · ${firstTone.name}`), `发音热身应显示声调名「${firstTone.name}」`);
      assert.ok(text.includes(firstTone.example.vi), `发音热身应显示 tone.example.vi「${firstTone.example.vi}」`);
      assert.ok(text.includes(`(${firstTone.example.zh})`), `发音热身应显示 tone.example.zh「${firstTone.example.zh}」`);
      assert.ok(!text.includes('Xin chào'), '发音热身不应回退到兜底文案 Xin chào');
      return `单元「${firstUnit.title}」/ 热身 ${firstTone.example.vi}`;
    });

    await check('学习地图渲染单元与课次', async () => {
      await clickTab(page, '学习');
      await page.waitFor(`document.body.innerText.includes(${JSON.stringify(firstUnit.title)})`, { label: '学习地图渲染', timeoutMs: 15_000 });
      const text = await page.text();
      assert.ok(text.includes(`第 ${firstUnit.order} 站`), '学习地图应显示站点序号');
      assert.ok(text.includes(firstLesson.title), `学习地图应显示课次「${firstLesson.title}」`);
      assert.ok(text.includes('进行中'), '当前课次应标记进行中');
      return `第 ${firstUnit.order} 站 · ${firstUnit.title}`;
    });

    await check('进入课次页展示本课目标 / 对话 / 新词', async () => {
      await clickByText(page, firstLesson.title, { exact: true });
      await page.waitFor('document.body.innerText.includes("本课目标")', { label: '课次页渲染', timeoutMs: 15_000 });
      const text = await page.text();
      assert.ok(text.includes(firstLesson.title), '课次页应显示课次标题');
      assert.ok(text.includes('听对话') || text.includes('语法贴士'), '课次页应显示对话或语法区块');
      assert.ok(text.includes('本课新词'), '课次页应显示本课新词区块');
      return `${firstLesson.id}`;
    });

    await check('复习页渲染卡片、翻面并评分后剩余数量减少', async () => {
      await clickTab(page, '复习');
      await page.waitFor('document.body.innerText.includes("剩 20 张")', { label: '复习页渲染', timeoutMs: 15_000 });
      let text = await page.text();
      assert.ok(text.includes('词汇') && text.includes('句子'), '复习页应有词汇/句子切换');
      assert.ok(text.includes('回想中文意思，点卡片翻面'), '复习卡应提示翻面');
      await clickByText(page, '回想中文意思，点卡片翻面');
      await page.waitFor('document.body.innerText.includes("释义") && document.body.innerText.includes("记得住吗？")', { label: '卡片翻面' });
      await clickByText(page, '记住了');
      await page.waitFor('document.body.innerText.includes("剩 19 张")', { label: '评分后进入下一张', timeoutMs: 15_000 });
      text = await page.text();
      assert.ok(!text.includes('剩 20 张'), '评分后应进入下一张卡');
      return '剩 20 张 → 剩 19 张';
    });

    await check('我的页展示账号、单元进度与统计', async () => {
      await clickTab(page, '我的');
      await page.waitFor('document.body.innerText.includes("@smoke_mobile_web")', { label: '我的页渲染', timeoutMs: 15_000 });
      const text = await page.text();
      assert.ok(text.includes('按单元进度'), '我的页应显示按单元进度');
      assert.ok(text.includes('已完成课次') && text.includes('今日待复习') && text.includes('平均正确率'), '我的页应显示统计项');
      assert.ok(text.includes(firstUnit.title), '我的页应显示单元进度列表');
      return '@smoke_mobile_web';
    });

    console.log('移动端页面 smoke 通过');
  } finally {
    if (page) await page.close();
    if (cdp) cdp.close();
    if (chrome) chrome.stop();
    await new Promise((resolve) => site.close(resolve));
    stopAll([api, mobile]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    removeTempDir(dataDir);
    removeTempDir(chromeDir);
    removeTempDir(exportDir);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
