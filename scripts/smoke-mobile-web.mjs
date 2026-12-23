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

async function clickByText(page, text, { exact = false } = {}) {
  const clicked = await page.evaluate(`(() => {
    const nodes = [...document.querySelectorAll('[role="button"], [role="tab"], [role="link"], a, button, div')];
    const matches = nodes.filter((node) => {
      const value = (node.textContent || '').trim();
      return ${exact ? `value === ${JSON.stringify(text)}` : `value.includes(${JSON.stringify(text)})`};
    });
    const deepest = matches.filter((node) => !matches.some((other) => other !== node && node.contains(other)));
    const textNode = deepest[0];
    if (!textNode) return false;
    const target = textNode.closest('[role="button"], [role="tab"], [role="link"], a, button');
    if (!target) return false;
    target.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`找不到含文本「${text}」的可点击元素`);
}

async function clickTab(page, label) {
  // tab 栏元素可能在 role="tab" 或 link 上；先找可点击角色里精确文本匹配的节点
  const clicked = await page.evaluate(`(() => {
    const tabs = [...document.querySelectorAll('[role="tab"], a, [role="button"], [role="link"]')];
    const match = tabs.find((node) => node.getAttribute('aria-label') === ${JSON.stringify(label)} || (node.textContent || '').trim() === ${JSON.stringify(label)});
    if (!match) return false;
    match.click();
    return true;
  })()`);
  if (!clicked) {
    if (process.env.VIET_BROWSER_DEBUG) console.log(await page.evaluate(`JSON.stringify([...document.querySelectorAll('a')].map(n => ({ text: n.textContent, role: n.getAttribute('role'), label: n.getAttribute('aria-label') })))`));
    await clickByText(page, label, { exact: true });
  }
}

/** 在自绘确认弹窗（ConfirmDialog 的 data-testid="confirm-dialog"）里点击指定文案的按钮。 */
async function clickDialogButton(page, label) {
  return page.evaluate(`(() => {
    const dialog = document.querySelector('[data-testid="confirm-dialog"]');
    if (!dialog) return false;
    const nodes = [...dialog.querySelectorAll('*')].filter(
      (node) => (node.textContent || '').trim() === ${JSON.stringify(label)},
    );
    const deepest = nodes.filter((node) => !nodes.some((other) => other !== node && node.contains(other)));
    const target = deepest[0];
    if (!target) return false;
    (target.closest('[role="button"]') ?? target).click();
    return true;
  })()`);
}

async function readDialogText(page) {
  return page.evaluate(`(() => {
    const dialog = document.querySelector('[data-testid="confirm-dialog"]');
    return dialog ? dialog.innerText : null;
  })()`);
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

  let mobile;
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
  const site = createStaticServer(exportDir);
  await new Promise((resolve) => site.listen(sitePort, '127.0.0.1', resolve));
  let chrome;
  let cdp;
  let page;
  try {
    await waitForHttp(`${apiBase}/api/config`, { proc: api, label: 'api' });
    // 串行启动：api 与 mobile-api 共用同一个 DATA_DIR（同一个 app.db），同时启动会争写锁（各自跑建表 SQL），
    // 谁先拿到锁谁赢，是竞态——CI 上表现为 "database is locked"。这里先等 api HTTP 就绪再起 mobile-api。
    mobile = startProcess('mobile-api', process.execPath, ['apps/mobile-api/dist/index.js'], {
      env: {
        ...process.env,
        DATA_DIR: dataDir,
        PORT: String(mobilePort),
        JWT_SECRET: 'smoke-mobile-web-secret',
        NODE_ENV: 'test',
        CORS_ORIGINS: siteBase,
      },
    });
    await waitForHttp(`${mobileBase}/api/v1/auth/login`, { proc: mobile, label: 'mobile-api' });
    const content = await (await fetch(`${apiBase}/api/content`)).json();
    const firstUnit = content.units[0];
    const firstLesson = content.lessons.find((lesson) => lesson.unitId === firstUnit.id) ?? content.lessons[0];
    const firstTone = content.pronunciation.tones[0];

    chrome = await launchChrome({ chromePath: findChrome(), userDataDir: chromeDir, port: chromePort });
    cdp = await Cdp.connect(chrome.wsUrl);
    page = await Page.create(cdp);
    await page.send('Runtime.enable');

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
      await page.waitFor(`document.body.innerText.includes(${JSON.stringify(`第 ${firstUnit.order} 站`)})`, { label: '学习地图渲染', timeoutMs: 15_000 });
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

    await check('练习 tab 渲染题型入口、答题小抄与高频词预览', async () => {
      await clickTab(page, '练习');
      await page.waitFor('document.body.innerText.includes("掌握得怎么样？换个方式检验一下。")', { label: '练习页渲染', timeoutMs: 15_000 });
      const text = await page.text();
      const kinds = ['听词选义', '听句选中文', '五句听写', '补声调', '中译越'];
      for (const title of kinds) {
        assert.ok(text.includes(title), `练习页应显示题型「${title}」`);
      }
      assert.ok(text.includes('每局 5 题'), '五句听写应标明每局 5 题');
      assert.ok((text.match(/每局 1～2 题/g) ?? []).length >= 4, '其余四类题型应标明每局 1～2 题');
      assert.ok(text.includes('开始一局练习（10 题）'), '练习页应有开始一局练习的入口');
      assert.ok(text.includes('答题小抄'), '练习页应显示答题小抄');
      assert.ok(text.includes('输入越南语时，可以不带声调，如「xin chao」也能判对。'), '答题小抄应说明可省略声调');
      assert.ok(text.includes('高频词抢先练'), '练习页应显示高频词抢先练');
      const previewWords = content.vocab.slice(0, 5);
      for (const item of previewWords) {
        assert.ok(text.includes(item.vi), `高频词预览应显示「${item.vi}」`);
        assert.ok(text.includes(item.zh), `高频词预览应显示释义「${item.zh}」`);
      }
      return `5 类题型 / 高频词 ${previewWords.length} 条`;
    });

    await check('音频：真实字节可用，播放加载/失败反馈可见（真机播放另行验收）', async () => {
      const AUDIO_LABEL = '[aria-label="播放越南语发音"]';
      const buttonCount = await page.count(AUDIO_LABEL);
      assert.ok(buttonCount >= 5, `练习页高频词预览应至少有 5 个播放按钮，实际 ${buttonCount}`);
      await page.evaluate(`document.querySelector(${JSON.stringify(AUDIO_LABEL)}).click()`);
      await page.waitFor(
        `(() => { const button = document.querySelector('[aria-label="正在加载越南语发音"]'); const playing = document.querySelector('[aria-label="停止越南语发音"]'); return button?.getAttribute('aria-busy') === 'true' || playing || document.querySelector('[role="alert"]')?.textContent?.includes('发音没能播放'); })()`,
        { label: '播放加载/失败反馈', timeoutMs: 10_000 },
      );

      // 不依赖真实发声（无头 Chrome 没有声卡）：只断言接口真的给出音频 URL，且 URL 能取到音频字节。
      const loginResponse = await fetch(`${mobileBase}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'smoke_mobile_web', password: USER_PASSWORD }),
      });
      assert.equal(loginResponse.status, 200, '音频断言用的独立登录应成功');
      const session = await loginResponse.json();
      const authHeaders = { Authorization: `Bearer ${session.accessToken}` };
      const indexResponse = await fetch(`${mobileBase}/api/v1/audio/index`, { headers: authHeaders });
      assert.equal(indexResponse.status, 200, '音频索引接口应返回 200');
      const { index } = await indexResponse.json();
      const entries = Object.entries(index ?? {});
      assert.ok(entries.length > 0, '音频索引不应为空');
      const [text, voices] = entries[0];
      const audioPath = voices?.female ?? voices?.male ?? Object.values(voices ?? {})[0];
      assert.ok(typeof audioPath === 'string' && audioPath.startsWith('/api/v1/audio/'), `音频索引应给出 /api/v1/audio/ 路径，实际 ${audioPath}`);
      const audioResponse = await fetch(`${mobileBase}${audioPath}`, { headers: authHeaders });
      assert.equal(audioResponse.status, 200, `音频地址 ${audioPath} 应可访问`);
      const bytes = (await audioResponse.arrayBuffer()).byteLength;
      assert.ok(bytes > 1000, `音频字节应大于 1000，实际 ${bytes}`);
      return `${buttonCount} 个播放按钮 / ${text} → ${bytes} 字节`;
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

    await check('练习一局 10 题：五种题型都能作答、得分与答对数一致、进度接口反映结果、待复习队列出现答错的卡片', async () => {
      const loginResponse = await fetch(`${mobileBase}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'smoke_mobile_web', password: USER_PASSWORD }),
      });
      const loginPayload = await loginResponse.json();
      assert.equal(loginResponse.status, 200, '练习断言用的独立登录应成功');
      const authHeaders = {
        Authorization: `Bearer ${loginPayload.accessToken}`,
        'Content-Type': 'application/json',
      };
      // 先把全部词句都推到盒子 1 以上，这样本局答对会晋级到盒子 2、答错回到盒子 1，盒位变化可区分。
      for (const item of content.vocab) {
        const primed = await fetch(`${mobileBase}/api/v1/progress/cards/vocab/${item.id}/grade`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ grade: 'good' }),
        });
        assert.equal(primed.status, 200, `预置词汇卡 ${item.id} 应成功`);
      }
      for (const item of content.sentences) {
        const primed = await fetch(`${mobileBase}/api/v1/progress/cards/sentence/${item.id}/grade`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ grade: 'good' }),
        });
        assert.equal(primed.status, 200, `预置句子卡 ${item.id} 应成功`);
      }
      const primedProgress = await (await fetch(`${mobileBase}/api/v1/progress`, { headers: authHeaders })).json();
      const primedBox = new Map(primedProgress.reviewCards.map((card) => [`${card.kind}:${card.itemId}`, card.box]));
      assert.equal(
        primedBox.size,
        content.vocab.length + content.sentences.length,
        '预置后每张词句卡都应存在',
      );
      for (const box of primedBox.values()) {
        assert.ok(box >= 1, `预置后盒位应至少为 1，实际 ${box}`);
      }

      await clickByText(page, '开始一局练习（10 题）');
      await page.waitFor("!!document.querySelector('[data-testid^=\"practice-question-\"]')", { label: '练习第一题', timeoutMs: 15_000 });

      const seenKinds = new Set();
      const answers = [];
      for (let index = 0; index < 10; index += 1) {
        const questionId = await page.evaluate(
          "document.querySelector('[data-testid^=\"practice-question-\"]').getAttribute('data-testid')",
        );
        const cardKey = questionId.slice('practice-question-'.length);
        const kindText = await page.evaluate(
          "document.querySelector('[data-testid=\"practice-kind\"]').innerText",
        );
        assert.ok(kindText.includes(`第 ${index + 1} / 10 题`), `题头应显示进度：${kindText}`);
        seenKinds.add(kindText.split('·')[0].trim());

        const optionCount = await page.count('[data-testid="practice-option"]');
        if (optionCount > 0) {
          assert.equal(optionCount, 4, '选择题应有 4 个选项');
          // 按题卡 id 从内容里找出正确释义，选对：覆盖「答对晋级」路径。
          const [cardKind, cardItemId] = cardKey.split(':');
          const source =
            cardKind === 'vocab'
              ? content.vocab.find((item) => item.id === cardItemId)
              : content.sentences.find((item) => item.id === cardItemId);
          assert.ok(source, `题卡 ${cardKey} 应能在内容里找到`);
          const options = await page.evaluate(
            "[...document.querySelectorAll('[data-testid=\"practice-option\"]')].map((node) => node.innerText.trim())",
          );
          const rightIndex = options.indexOf(source.zh);
          assert.ok(rightIndex >= 0, `选项里应包含正确释义「${source.zh}」：${options.join(' / ')}`);
          await page.evaluate(`document.querySelectorAll('[data-testid="practice-option"]')[${rightIndex}].click()`);
        } else {
          // 输入题故意写一个不对的答案：验证「答错」这条路径也写入进度与待复习队列。
          await page.typeInto('[data-testid="practice-input"]', 'xin loi');
          await clickByText(page, '提交', { exact: true });
        }
        await page.waitFor("!!document.querySelector('[data-testid=\"practice-feedback\"]')", {
          label: `第 ${index + 1} 题判分反馈`,
          timeoutMs: 10_000,
        });
        const feedback = await page.evaluate(
          "document.querySelector('[data-testid=\"practice-feedback\"]').innerText",
        );
        const ok = feedback.includes('✓ 答对了');
        assert.ok(ok || feedback.includes('✗ 答错了'), `第 ${index + 1} 题应给出明确对错反馈：${feedback}`);
        assert.ok(feedback.includes('正确答案：'), '每题反馈都应展示正确答案');
        answers.push({ key: cardKey, ok, choice: optionCount > 0 });

        const isLast = index === 9;
        await clickByText(page, isLast ? '看结果' : '下一题', { exact: true });
      }

      await page.waitFor("!!document.querySelector('[data-testid=\"practice-result\"]')", {
        label: '练习结算页',
        timeoutMs: 15_000,
      });
      const correct = answers.filter((item) => item.ok).length;
      const percent = Math.round((correct / 10) * 100);
      const scoreText = await page.evaluate(
        "document.querySelector('[data-testid=\"practice-score\"]').innerText",
      );
      assert.equal(scoreText.trim(), `答对 ${correct} / 10 题`, `结算页得分应与答对数一致：${scoreText}`);
      const resultText = await page.evaluate(
        "document.querySelector('[data-testid=\"practice-result\"]').innerText",
      );
      assert.ok(resultText.includes(`得分 ${percent}%`), `结算页应显示得分 ${percent}%：${resultText}`);
      await page.waitFor("!document.body.innerText.includes('正在保存进度')", {
        label: '进度保存完成',
        timeoutMs: 15_000,
      });
      const reviewCount = await page.count('[data-testid="practice-review-item"]');
      assert.equal(reviewCount, 10 - correct, '待复习队列应列出全部答错的卡片');
      const bodyText = await page.text();
      assert.ok(bodyText.includes(`待复习队列（${10 - correct}）`), '结算页应显示待复习队列标题与数量');
      for (const kind of ['听词选义', '听句选中文', '五句听写', '补声调', '中译越']) {
        assert.ok(seenKinds.has(kind), `本局应出现题型「${kind}」，实际 ${[...seenKinds].join('、')}`);
      }
      const choiceCount = answers.filter((item) => item.choice).length;
      assert.ok(choiceCount >= 2, `本局应至少 2 道选择题，实际 ${choiceCount}`);
      assert.equal(correct, choiceCount, `选择题都选了正确项、输入题都故意答错，答对数 ${correct} 应等于选择题数 ${choiceCount}`);

      const after = await (await fetch(`${mobileBase}/api/v1/progress`, { headers: authHeaders })).json();
      const boxAfter = new Map(after.reviewCards.map((card) => [`${card.kind}:${card.itemId}`, card.box]));
      for (const answer of answers) {
        const before = primedBox.get(answer.key);
        const expected = answer.ok ? Math.min(before + 1, 5) : 1;
        assert.equal(
          boxAfter.get(answer.key),
          expected,
          `卡片 ${answer.key} ${answer.ok ? '答对应答对晋级' : '答错应回到盒子 1'}，实际 ${boxAfter.get(answer.key)}`,
        );
      }

      await clickByText(page, '去复习', { exact: true });
      await page.waitFor(
        'document.body.innerText.includes("今日复习全部完成") || document.body.innerText.includes("还没有可复习的卡片") || document.body.innerText.includes("剩 ")',
        { label: '去复习进入复习页', timeoutMs: 15_000 },
      );
      return `答对 ${correct}/10（${percent}%）/ 5 类题型全出现 / 待复习 ${10 - correct} 张 / 盒位与答对记录一致`;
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

    await check('重置进度：自绘确认弹窗可取消，确认后清空进度并弹出已重置提示', async () => {
      const loginResponse = await fetch(`${mobileBase}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'smoke_mobile_web', password: USER_PASSWORD }),
      });
      const loginPayload = await loginResponse.json();
      assert.equal(loginResponse.status, 200, '重置前应能用接口登录');
      const authHeaders = { Authorization: `Bearer ${loginPayload.accessToken}` };
      const beforeProgress = await (await fetch(`${mobileBase}/api/v1/progress`, { headers: authHeaders })).json();
      assert.ok(beforeProgress.reviewCards.length > 0, '重置前复习页的评分应已写入进度（reviewCards 非空）');

      await clickByText(page, '重置全部学习进度', { exact: true });
      await page.waitFor("!!document.querySelector('[data-testid=\"confirm-dialog\"]')", { label: '重置进度确认弹窗', timeoutMs: 10_000 });
      const confirmText = await readDialogText(page);
      assert.ok(confirmText.includes('重置全部学习进度'), '确认弹窗应显示标题「重置全部学习进度」');
      assert.ok(confirmText.includes('将清空已完成的课程、成绩与全部复习卡片，此操作不可恢复。确定要重置吗？'), '确认弹窗应说明重置的后果');

      const cancelled = await clickDialogButton(page, '再想想');
      assert.equal(cancelled, true, '确认弹窗应有「再想想」取消按钮');
      await page.waitFor("!document.querySelector('[data-testid=\"confirm-dialog\"]')", { label: '取消后弹窗关闭', timeoutMs: 5_000 });
      const afterCancel = await (await fetch(`${mobileBase}/api/v1/progress`, { headers: authHeaders })).json();
      assert.equal(afterCancel.reviewCards.length, beforeProgress.reviewCards.length, '取消重置后进度应保持不变');

      await clickByText(page, '重置全部学习进度', { exact: true });
      await page.waitFor("!!document.querySelector('[data-testid=\"confirm-dialog\"]')", { label: '重置进度确认弹窗（第二次）', timeoutMs: 10_000 });
      const confirmed = await clickDialogButton(page, '确定重置');
      assert.equal(confirmed, true, '确认弹窗应有「确定重置」按钮');
      await page.waitFor(
        "document.querySelector('[data-testid=\"confirm-dialog\"]')?.innerText.includes('已重置')",
        { label: '已重置提示弹窗', timeoutMs: 15_000 },
      );
      const doneText = await readDialogText(page);
      assert.ok(doneText.includes('学习进度已清空，旅程重新开始。'), '已重置提示弹窗应说明进度已清空');
      const dismissed = await clickDialogButton(page, '知道了');
      assert.equal(dismissed, true, '已重置提示弹窗应有「知道了」按钮');
      await page.waitFor("!document.querySelector('[data-testid=\"confirm-dialog\"]')", { label: '提示弹窗关闭', timeoutMs: 5_000 });

      const afterReset = await (await fetch(`${mobileBase}/api/v1/progress`, { headers: authHeaders })).json();
      assert.equal(afterReset.reviewCards.length, 0, '确认重置后进度接口的 reviewCards 应清空');
      assert.equal(afterReset.completedLessonIds.length, 0, '确认重置后进度接口的 completedLessonIds 应清空');
      return `取消不生效（进度仍有 ${afterCancel.reviewCards.length} 张卡）→ 确认后进度清空并提示已重置`;
    });

    await check('退出登录：确认弹窗后回到登录页，本地会话清除且 refreshToken 被吊销', async () => {
      const stored = await page.evaluate("window.localStorage.getItem('viet.mobile.session')");
      assert.ok(typeof stored === 'string' && stored.length > 0, '登录后本地应存有会话');
      const refreshToken = JSON.parse(stored).refreshToken;
      assert.ok(typeof refreshToken === 'string' && refreshToken.length > 0, '本地会话应包含 refreshToken');

      await clickByText(page, '退出', { exact: true });
      await page.waitFor("!!document.querySelector('[data-testid=\"confirm-dialog\"]')", { label: '退出登录确认弹窗', timeoutMs: 10_000 });
      const dialogText = await readDialogText(page);
      assert.ok(dialogText.includes('退出登录'), '确认弹窗应显示标题「退出登录」');
      assert.ok(dialogText.includes('退出后本地会话将被清除。'), '确认弹窗应说明退出会清除本地会话');
      const confirmed = await clickDialogButton(page, '退出');
      assert.equal(confirmed, true, '确认弹窗应有「退出」按钮');

      await page.waitFor('document.body.innerText.includes("欢迎回来")', { label: '退出后回到登录页', timeoutMs: 15_000 });
      const afterLogout = await page.evaluate("window.localStorage.getItem('viet.mobile.session')");
      assert.equal(afterLogout, null, '退出后本地会话应被清除');

      const refreshResponse = await fetch(`${mobileBase}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      const refreshPayload = await refreshResponse.json();
      assert.equal(refreshResponse.status, 401, '退出后旧 refreshToken 应无法刷新');
      const code = refreshPayload?.error?.code;
      assert.ok(['invalid_refresh_token', 'token_reused'].includes(code), `旧 refreshToken 应返回 invalid_refresh_token/token_reused，实际 ${code}`);
      return `回到登录页 / refresh 返回 ${code}`;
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
