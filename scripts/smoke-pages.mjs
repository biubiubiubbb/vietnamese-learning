import assert from 'node:assert/strict';
import { ROOT, freePort, removeTempDir, startProcess, stopAll, tempDir, waitForHttp } from './lib.mjs';
import { Cdp, Page, createSiteServer, findChrome, launchChrome } from './lib-browser.mjs';

const ADMIN_PASSWORD = 'smoke-admin-pass-123';
const USER_PASSWORD = 'Passw0rd123';

const PRACTICE_MODES = [
  { key: 'listen-word', kind: 'choice', label: '听词选义' },
  { key: 'listen-sentence', kind: 'choice', label: '听句选中文' },
  { key: 'dictation', kind: 'input', label: '听写句子' },
  { key: 'untoned', kind: 'input', label: '补全声调' },
  { key: 'translate', kind: 'input', label: '中译越' },
];

async function check(label, fn) {
  try {
    const detail = await fn();
    console.log(`  ok  ${label}${detail ? `（${detail}）` : ''}`);
  } catch (error) {
    console.error(`  FAIL ${label}`);
    throw error;
  }
}

async function displayedText(page) {
  return page.evaluate(`(() => {
    const el = [...document.querySelectorAll('div')].find((node) => node.style.fontSize === '26px');
    return el ? el.textContent.trim() : '';
  })()`);
}

async function currentFeedback(page) {
  return page.evaluate(`(() => {
    const el = [...document.querySelectorAll('strong')].find((node) => (node.textContent || '').includes('答对了') || (node.textContent || '').includes('✗'));
    return el ? el.textContent.trim() : '';
  })()`);
}

async function runPracticeMode(page, siteBase, vocabByZh, mode) {
  await page.navigate(`${siteBase}/practice?mode=${mode.key}`);
  await page.waitFor('document.body.innerText.includes("练习")', { label: `${mode.key} 页面加载` });
  await page.waitFor('document.body.innerText.includes("第 1 /")', { label: `${mode.key} 第一题渲染` });

  const pressed = await page.evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === ${JSON.stringify(mode.label)});
    return el ? el.getAttribute('aria-pressed') : null;
  })()`);
  assert.equal(pressed, 'true', `${mode.key} 对应题型按钮应处于选中态`);

  const results = [];
  for (let guard = 0; guard < 30; guard += 1) {
    if (await page.evaluate('document.body.innerText.includes("本组得分")')) break;

    const submitted = await page.evaluate('document.body.innerText.includes("✓ 答对了") || document.body.innerText.includes("✗")');
    if (!submitted) {
      let input = 'zzz';
      let uniqueLookup = null;
      if (mode.kind === 'choice') {
        const picked = await page.evaluate(`(() => {
          const buttons = [...document.querySelectorAll('.card button')].filter((node) => {
            const text = node.textContent.trim();
            return text && !text.includes('播放') && text !== '提交' && !text.includes('提示');
          });
          if (buttons.length === 0) return false;
          buttons[0].click();
          return true;
        })()`);
        assert.ok(picked, `${mode.key} 应渲染选项按钮`);
        await page.waitFor('[...document.querySelectorAll("button")].some((node) => node.textContent.trim() === "提交" && !node.disabled)', {
          label: `${mode.key} 选中选项后提交按钮可用`,
        });
      } else {
        if (mode.key === 'translate') {
          const zh = await displayedText(page);
          const candidates = vocabByZh.get(zh) ?? [];
          input = candidates[0] ?? 'zzz';
          uniqueLookup = candidates.length === 1;
        } else if (mode.key === 'untoned') {
          input = (await displayedText(page)) || 'zzz';
        }
        await page.typeInto('input', input);
      }
      await page.clickText('提交');
      await page.waitFor('document.body.innerText.includes("✓ 答对了") || document.body.innerText.includes("✗")', {
        label: `${mode.key} 提交后出现对错反馈`,
      });
      const feedback = await currentFeedback(page);
      const after = await page.text();
      results.push({
        input,
        feedback,
        ok: feedback.includes('✓ 答对了'),
        answerShown: after.includes('正确答案：'),
        uniqueLookup,
      });
    }

    const nextLabel = await page.evaluate(`(() => {
      const el = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('下一题') || node.textContent.includes('看结果'));
      return el ? el.textContent : '';
    })()`);
    assert.ok(nextLabel, `${mode.key} 提交后应出现下一题或看结果按钮`);
    if (nextLabel.includes('看结果')) {
      await page.clickText('看结果');
      await page.waitFor('document.body.innerText.includes("本组得分")', { label: `${mode.key} 结束页` });
      break;
    }
    await page.clickText('下一题');
    await page.waitFor('!(document.body.innerText.includes("✓ 答对了") || document.body.innerText.includes("✗"))', {
      label: `${mode.key} 切换到下一题`,
    });
  }

  const finalText = await page.text();
  const scoreMatch = /本组得分 (\d+) \/ (\d+)/.exec(finalText);
  assert.ok(scoreMatch, `${mode.key} 结束页应展示「本组得分 X / N」`);
  const score = Number(scoreMatch[1]);
  const total = Number(scoreMatch[2]);
  assert.equal(total, results.length, `${mode.key} 总题数应与作答次数一致`);
  assert.equal(score, results.filter((item) => item.ok).length, `${mode.key} 得分应与答对次数一致`);
  assert.ok(finalText.includes('去复习'), `${mode.key} 结束页应有去复习入口`);

  return { results, score, total };
}

async function runPractice(page, siteBase, vocabByZh) {
  console.log('web /practice 五种题型');
  for (const mode of PRACTICE_MODES) {
    await check(`/practice?mode=${mode.key}（${mode.label}）答题、反馈与得分`, async () => {
      const { results, score, total } = await runPracticeMode(page, siteBase, vocabByZh, mode);
      assert.ok(results.length > 0, `${mode.key} 应至少答一题`);
      for (const item of results) {
        assert.ok(item.feedback.length > 0, `${mode.key} 每次提交都应出现对错反馈`);
      }
      if (mode.key === 'dictation') {
        for (const item of results) {
          assert.ok(item.feedback.includes('✗ 再听一遍试试'), `听写乱填应判错：${item.feedback}`);
          assert.ok(item.answerShown, '听写判错后应展示正确答案');
        }
      }
      if (mode.key === 'untoned') {
        for (const item of results) {
          assert.ok(
            item.feedback.includes('✓ 答对了') || item.feedback.includes('字母对了，声调还没写对'),
            `补全声调输入去调文本应判对或提示声调不对：${item.feedback}`,
          );
          if (!item.ok) assert.ok(item.answerShown, '补全声调判错后应展示正确答案');
        }
      }
      if (mode.key === 'translate') {
        // 中文释义唯一对应词条时，输入该词条越南语必须判对
        const uniqueResults = results.filter((item) => item.uniqueLookup === true);
        assert.ok(uniqueResults.length >= 1, '中译越应至少出现一道中文释义唯一对应的题');
        for (const item of uniqueResults) {
          assert.ok(item.ok, `中译越输入正确越南语应判对：${item.input} → ${item.feedback}`);
        }
        for (const item of results) {
          assert.ok(item.feedback.includes('✓ 答对了') || item.feedback.includes('✗ 再听一遍试试'), `中译越反馈文案异常：${item.feedback}`);
          if (!item.ok) assert.ok(item.answerShown, '中译越答错后应展示正确答案');
        }
      }
      if (mode.kind === 'choice') {
        for (const item of results) {
          assert.ok(
            item.feedback.includes('✓ 答对了') || item.feedback.includes('✗ 再听一遍试试'),
            `选择题反馈文案应为答对或答错：${item.feedback}`,
          );
          if (!item.ok) assert.ok(item.answerShown, '选择题答错后应展示正确答案');
        }
      }
      return `答对 ${score}/${total}`;
    });
  }
}

const GROUP_RUNNERS = {
  practice: runPractice,
};

async function main() {
  const requested = process.argv.slice(2);
  const groups = requested.length > 0 ? requested : Object.keys(GROUP_RUNNERS);
  const unknown = groups.filter((group) => !Object.hasOwn(GROUP_RUNNERS, group));
  if (unknown.length > 0) {
    console.error(`未知的页面 smoke 组：${unknown.join(', ')}；可选：${Object.keys(GROUP_RUNNERS).join(', ')}`);
    process.exit(2);
  }

  const dataDir = tempDir('smoke-pages');
  const chromeDir = tempDir('smoke-pages-chrome');
  const apiPort = await freePort();
  const sitePort = await freePort();
  const chromePort = await freePort();
  const siteBase = `http://127.0.0.1:${sitePort}`;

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
  const site = createSiteServer(apiPort, ROOT);
  await new Promise((resolve) => site.listen(sitePort, '127.0.0.1', resolve));
  let chrome;
  let cdp;
  let page;
  try {
    await waitForHttp(`http://127.0.0.1:${apiPort}/api/config`, { proc: api, label: 'api' });

    const register = await fetch(`http://127.0.0.1:${apiPort}/api/account/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'smoke_pages', password: USER_PASSWORD }),
    });
    assert.equal(register.status, 201, '注册测试账号失败');
    const setCookie = register.headers.getSetCookie().find((item) => item.startsWith('user_session='));
    assert.ok(setCookie, '注册后应下发 user_session Cookie');
    const sessionToken = setCookie.split(';')[0].slice('user_session='.length);

    const content = await (await fetch(`http://127.0.0.1:${apiPort}/api/content`)).json();
    const vocabByZh = new Map();
    for (const item of content.vocab) {
      const key = String(item.zh).trim();
      const list = vocabByZh.get(key) ?? [];
      list.push(item.vi);
      vocabByZh.set(key, list);
    }

    chrome = await launchChrome({ chromePath: findChrome(), userDataDir: chromeDir, port: chromePort });
    cdp = await Cdp.connect(chrome.wsUrl);
    page = await Page.create(cdp);
    await page.setCookie('user_session', sessionToken, `${siteBase}/`);

    for (const group of groups) {
      await GROUP_RUNNERS[group](page, siteBase, vocabByZh);
    }
    console.log('页面 smoke 通过');
  } finally {
    if (page) await page.close();
    if (cdp) cdp.close();
    if (chrome) chrome.stop();
    await new Promise((resolve) => site.close(resolve));
    stopAll([api]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    removeTempDir(dataDir);
    removeTempDir(chromeDir);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
