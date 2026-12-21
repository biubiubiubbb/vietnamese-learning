import assert from 'node:assert/strict';
import path from 'node:path';
import { createDbClient } from '@viet/shared/server/db';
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
          // 主人拍板：补全声调题型接受不带声调的答案，去掉声调的输入必须判对
          assert.ok(
            item.feedback.includes('✓ 答对了'),
            `补全声调输入去调文本应判对：${item.input} → ${item.feedback}`,
          );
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

async function runVocabulary(ctx) {
  const { page, siteBase, content } = ctx;
  console.log('web /vocabulary');
  const readCount = async () => {
    const text = await page.text();
    const match = /共 (\d+) 个词条/.exec(text);
    return match ? Number(match[1]) : null;
  };

  await check('词汇页加载、词条总数与接口一致', async () => {
    await page.navigate(`${siteBase}/vocabulary`);
    await page.waitFor('document.body.innerText.includes("共 ") && document.body.innerText.includes("个词条")', { label: '词汇页渲染' });
    const total = await readCount();
    assert.equal(total, content.vocab.length, '页面词条总数应与 /api/content 一致');
    assert.equal(await page.count('.word-card'), total, '初始应渲染全部词条卡片');
    return `${total} 个词条`;
  });

  await check('词条卡片展示越南语 / 中文 / 词性 / 发音按钮', async () => {
    const firstItem = content.vocab[0];
    const card = await page.evaluate(`(() => {
      const el = document.querySelector('.word-card');
      return el ? { text: el.innerText, buttons: el.querySelectorAll('button').length } : null;
    })()`);
    assert.ok(card, '应存在词条卡片');
    assert.ok(card.text.includes(firstItem.vi), `卡片应显示越南语「${firstItem.vi}」`);
    assert.ok(card.text.includes(firstItem.zh), `卡片应显示中文「${firstItem.zh}」`);
    assert.match(card.text, /名词|动词|形容词|副词|代词|数词|量词|介词|连词|助词|短语/, '卡片应显示词性标签');
    assert.ok(card.buttons >= 1, '卡片应有发音按钮');
    return firstItem.vi;
  });

  await check('搜索过滤后列表数量变化且内容匹配', async () => {
    const total = await readCount();
    await page.typeInto('input', 'xin chào');
    await page.waitFor(`!document.body.innerText.includes("共 ${total} 个词条")`, { label: '搜索后数量变化' });
    const filtered = await readCount();
    assert.ok(filtered !== null && filtered >= 1 && filtered < total, `搜索 xin chào 应缩小结果（${filtered}/${total}）`);
    assert.equal(await page.count('.word-card'), filtered, '卡片数量应与「共 N 个词条」一致');
    const cardTexts = await page.evaluate(`[...document.querySelectorAll('.word-card')].map((el) => el.innerText)`);
    for (const text of cardTexts) assert.ok(text.toLowerCase().includes('xin chào'), '过滤结果都应包含搜索词');

    // 中文关键词也能命中（按 zh 过滤）
    await page.typeInto('input', '');
    await page.waitFor(`document.body.innerText.includes("共 ${total} 个词条")`, { label: '清空搜索后恢复全量' });
    await page.typeInto('input', '你好');
    await page.waitFor(`!document.body.innerText.includes("共 ${total} 个词条")`, { label: '中文搜索后数量变化' });
    const zhFiltered = await readCount();
    assert.ok(zhFiltered !== null && zhFiltered >= 1 && zhFiltered < total, '中文搜索应缩小结果');
    const zhTexts = await page.evaluate(`[...document.querySelectorAll('.word-card')].map((el) => el.innerText)`);
    for (const text of zhTexts) assert.ok(text.includes('你好'), '中文过滤结果都应包含「你好」');

    await page.typeInto('input', '');
    await page.waitFor(`document.body.innerText.includes("共 ${total} 个词条")`, { label: '清空搜索恢复全量' });
    return `xin chào→${filtered}，你好→${zhFiltered}`;
  });

  await check('跳复习链接指向 /review', async () => {
    const link = await page.evaluate(`(() => {
      const el = document.querySelector('a[href="/review"]');
      return el ? el.textContent.trim() : null;
    })()`);
    assert.ok(link, '应存在指向 /review 的链接');
    assert.ok(link.includes('复习'), `链接文案应包含「复习」：${link}`);
    return link;
  });
}

async function waitUntil(fn, { timeoutMs = 10_000, label = '条件' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`等待超时（${label}）`);
}

async function runLessonPractice(ctx) {
  const { page, siteBase, content, apiPort, sessionToken } = ctx;
  console.log('web /lesson/:lessonId/practice');
  const lesson = content.lessons[0];

  await check('课次练习页渲染标题与题目区', async () => {
    await page.navigate(`${siteBase}/lesson/${lesson.id}/practice`);
    await page.waitFor(`document.body.innerText.includes(${JSON.stringify(`练习 · ${lesson.title}`)})`, { label: '课次练习页渲染' });
    const text = await page.text();
    assert.ok(text.includes('句子练习') || text.includes('课文练习'), '应渲染句子练习或课文练习区');
    assert.match(text, /本课共 \d+ 题/, '应展示题目总数');
    return lesson.id;
  });

  await check('逐题作答：出现对错反馈与正确答案，全部答完出现得分与完成按钮', async () => {
    const feedbacks = [];
    for (let guard = 0; guard < 60; guard += 1) {
      const target = await page.evaluate(`(() => {
        const cards = [...document.querySelectorAll('.card.mb16')];
        const idx = cards.findIndex((card) => [...card.querySelectorAll('button')].some((node) => node.textContent.trim() === '提交'));
        if (idx === -1) return null;
        const card = cards[idx];
        return {
          idx,
          hasInput: Boolean(card.querySelector('input')),
          bankButtons: card.querySelectorAll('.order-bank:not(.answer) button').length,
        };
      })()`);
      if (!target) break;

      if (target.hasInput) {
        await page.evaluate(`(() => {
          const card = document.querySelectorAll('.card.mb16')[${target.idx}];
          const el = card.querySelector('input');
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(el, 'zzz');
          el.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
      } else if (target.bankButtons > 0) {
        for (let step = 0; step < 30; step += 1) {
          const state = await page.evaluate(`(() => {
            const card = document.querySelectorAll('.card.mb16')[${target.idx}];
            const submit = [...card.querySelectorAll('button')].find((node) => node.textContent.trim() === '提交');
            const chunk = card.querySelector('.order-bank:not(.answer) button');
            return { enabled: Boolean(submit && !submit.disabled), hasChunk: Boolean(chunk), before: card.querySelectorAll('.order-bank:not(.answer) button').length };
          })()`);
          if (state.enabled || !state.hasChunk) break;
          await page.evaluate(`(() => {
            document.querySelectorAll('.card.mb16')[${target.idx}].querySelector('.order-bank:not(.answer) button').click();
          })()`);
          await page.waitFor(`document.querySelectorAll('.card.mb16')[${target.idx}].querySelectorAll('.order-bank:not(.answer) button').length < ${state.before}`, {
            label: '词序题选中词块',
          });
        }
      } else {
        await page.evaluate(`(() => {
          const card = document.querySelectorAll('.card.mb16')[${target.idx}];
          const btn = [...card.querySelectorAll('button')].find((node) => {
            const text = node.textContent.trim();
            return text && !text.includes('播放') && text !== '提交' && !text.includes('提示') && !node.classList.contains('sentence-chunk');
          });
          if (btn) btn.click();
        })()`);
      }

      await page.waitFor(`(() => {
        const card = document.querySelectorAll('.card.mb16')[${target.idx}];
        const btn = [...card.querySelectorAll('button')].find((node) => node.textContent.trim() === '提交');
        return Boolean(btn && !btn.disabled);
      })()`, { label: '作答后提交按钮可用' });
      await page.evaluate(`(() => {
        const card = document.querySelectorAll('.card.mb16')[${target.idx}];
        const btn = [...card.querySelectorAll('button')].find((node) => node.textContent.trim() === '提交');
        btn.click();
      })()`);
      await page.waitFor(`(() => {
        const card = document.querySelectorAll('.card.mb16')[${target.idx}];
        const text = card.innerText;
        return text.includes('✓ 答对了') || text.includes('✗');
      })()`, { label: '提交后出现对错反馈' });
      const feedback = await page.evaluate(`(() => {
        const card = document.querySelectorAll('.card.mb16')[${target.idx}];
        const el = [...card.querySelectorAll('strong')].find((node) => (node.textContent || '').includes('答对了') || (node.textContent || '').includes('✗'));
        return { feedback: el ? el.textContent.trim() : '', text: card.innerText };
      })()`);
      assert.ok(
        feedback.feedback.includes('✓ 答对了') || feedback.feedback.includes('✗ 再想想') || feedback.feedback.includes('✗ 正确答案：'),
        `反馈文案应为答对或答错：${feedback.feedback}`,
      );
      if (target.hasInput && !feedback.feedback.includes('✓ 答对了')) {
        assert.match(feedback.text, /正确答案：|参考答案：/, '填空题答错应展示正确答案或参考答案');
      }
      feedbacks.push(feedback.feedback);
    }
    assert.ok(feedbacks.length >= 1, '应至少作答一道题');
    assert.ok(feedbacks.some((item) => item.startsWith('✗')), '乱填答案应出现判错反馈');

    const text = await page.text();
    const scoreMatch = /得分 (\d+) \/ (\d+)/.exec(text);
    assert.ok(scoreMatch, '全部答完应出现「得分 X / N」');
    assert.ok(text.includes('完成本课，盖章打卡'), '全部答完应出现「完成本课，盖章打卡」按钮');
    return `作答 ${feedbacks.length} 题，得分 ${scoreMatch[1]}/${scoreMatch[2]}`;
  });

  await check('完成本课盖章并写入 api 进度', async () => {
    await page.clickText('完成本课，盖章打卡');
    await page.waitFor('document.body.innerText.includes("已完成 ✓")', { label: '盖章完成状态' });
    await waitUntil(async () => {
      const response = await fetch(`http://127.0.0.1:${apiPort}/api/account/progress`, {
        headers: { Cookie: `user_session=${sessionToken}` },
      });
      if (!response.ok) return false;
      const progress = await response.json();
      return Array.isArray(progress.completedLessons) && progress.completedLessons.includes(lesson.id);
    }, { label: '课次完成写入 api 进度' });
    return `completedLessons 包含 ${lesson.id}`;
  });

  await check('影子跟读：无麦克风权限时给出降级提示', async () => {
    await page.navigate(`${siteBase}/pronunciation`);
    await page.waitFor('document.body.innerText.includes("跟读录音")', { label: '跟读录音区块渲染' });
    const fallback = 'document.body.innerText.includes("当前浏览器不支持录音")';
    const clicked = await page.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.includes('开始录音'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (clicked) {
      await page.waitFor(
        `${fallback} || document.body.innerText.includes("麦克风权限被拒绝") || document.body.innerText.includes("没有找到可用的麦克风") || document.body.innerText.includes("没能打开麦克风")`,
        { label: '麦克风降级提示' },
      );
    } else {
      await page.waitFor(fallback, { label: '浏览器不支持录音提示' });
    }
    return clicked ? '点击开始录音后出现权限/设备降级提示' : '显示浏览器不支持录音降级提示';
  });
}

async function runPronunciation(ctx) {
  const { page, siteBase, content } = ctx;
  console.log('web /pronunciation');

  await check('发音页渲染六个声调 / 29 个字母 / 易混音 / 标调规则', async () => {
    await page.navigate(`${siteBase}/pronunciation`);
    await page.waitFor('document.body.innerText.includes("发音中心")', { label: '发音页渲染' });
    const info = await page.evaluate(`(() => {
      const sections = [...document.querySelectorAll('section.section')];
      const byHead = (title) => sections.find((section) => {
        const head = section.querySelector('h2');
        return head && head.textContent.trim() === title;
      });
      const tones = byHead('六个声调');
      const letters = byHead('29 个字母');
      const confusables = byHead('易混音');
      const rules = byHead('标调规则');
      const toneGrid = tones ? [...tones.querySelectorAll('div')].find((node) => node.style.display === 'grid') : null;
      return {
        toneRows: toneGrid ? toneGrid.children.length : 0,
        toneText: tones ? tones.innerText : '',
        letterCards: letters ? letters.querySelectorAll('.word-card').length : 0,
        confusableText: confusables ? confusables.innerText : '',
        pairMarks: confusables ? [...confusables.querySelectorAll('span')].filter((node) => node.textContent.trim() === 'vs').length : 0,
        ruleText: rules ? rules.innerText : '',
      };
    })()`);

    assert.equal(info.toneRows, 6, '六个声调区块应渲染 6 行声调');
    for (const tone of content.pronunciation.tones) {
      assert.ok(info.toneText.includes(tone.name), `六个声调应包含「${tone.name}」`);
      assert.ok(info.toneText.includes(tone.example.vi), `六个声调应展示例词「${tone.example.vi}」`);
      assert.ok(info.toneText.includes(tone.example.zh), `六个声调应展示例义「${tone.example.zh}」`);
    }
    assert.ok(info.toneText.includes('记忆钩子'), '六个声调应包含记忆钩子文案');

    assert.equal(info.letterCards, 29, '29 个字母区块应渲染 29 张字母卡片');

    assert.ok(info.confusableText.includes('最小对立体'), '易混音区块应包含最小对立体');
    assert.equal(
      info.pairMarks,
      content.pronunciation.minimalPairs.length,
      `最小对立体数量应为 ${content.pronunciation.minimalPairs.length}`,
    );

    assert.ok(info.ruleText.includes('声调符号标在哪个元音上'), '标调规则应包含「声调符号标在哪个元音上」');
    assert.ok(info.ruleText.includes('qu 和 gi 视为一个辅音'), '标调规则应包含「qu 和 gi 视为一个辅音」');
    return `声调 6、字母 29、最小对立体 ${info.pairMarks}`;
  });

  await check('首页发音热身展示每个声调的 tone.example.vi（回归断言，不出现兜底/undefined）', async () => {
    await page.navigate(`${siteBase}/`);
    await page.waitFor('document.body.innerText.includes("1 分钟发音热身")', { label: '首页发音热身渲染' });
    const sectionText = await page.evaluate(`(() => {
      const heading = [...document.querySelectorAll('h3')].find((node) => node.textContent.includes('1 分钟发音热身'));
      const card = heading ? heading.closest('.card') : null;
      return card ? card.innerText : '';
    })()`);
    assert.ok(sectionText.length > 0, '应找到首页发音热身卡片');
    for (const tone of content.pronunciation.tones) {
      assert.ok(sectionText.includes(tone.example.vi), `发音热身应显示 tone.example.vi「${tone.example.vi}」`);
    }
    assert.ok(!/undefined|NaN|暂无|—/.test(sectionText), `发音热身不应出现兜底/占位文案：${sectionText.replace(/\s+/g, ' ')}`);
    return content.pronunciation.tones.map((tone) => tone.example.vi).join(' / ');
  });
}


/** SPA 内跳转（不刷新页面），用于验证页面在进入时自己拉取内容。 */
async function spaNavigate(page, target) {
  await page.evaluate(`(() => {
    window.history.pushState({}, '', ${JSON.stringify(target)});
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    return true;
  })()`);
}

/** 管理员登录，返回 admin_session Cookie（后台改内容的真实入口）。 */
async function adminLogin(apiPort) {
  const response = await fetch(`http://127.0.0.1:${apiPort}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: ADMIN_PASSWORD }),
  });
  assert.equal(response.status, 200, '管理员登录失败');
  const cookie = response.headers.getSetCookie().find((item) => item.startsWith('admin_session='));
  assert.ok(cookie, '管理员登录应下发 admin_session Cookie');
  return cookie.split(';')[0];
}

/** 直接改冒烟用的临时库：把词条与句子裁剪成指定内容（后台接口不允许删除被引用的词条）。 */
function replacePracticeContent(dataDir, { vocabRows = [], sentenceRows = [] }) {
  const db = createDbClient(path.join(dataDir, 'app.db'));
  db.exec('DELETE FROM vocab');
  db.exec('DELETE FROM sentences');
  const insertVocab = db.prepare('INSERT INTO vocab (id, vi, zh, pos, tags) VALUES (?, ?, ?, ?, ?)');
  for (const row of vocabRows) insertVocab.run(row.id, row.vi, row.zh, row.pos, '[]');
  const insertSentence = db.prepare(
    'INSERT INTO sentences (id, lesson_id, sort_order, vi, zh, tag, chunks, exercises) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  for (const row of sentenceRows) {
    insertSentence.run(row.id, row.lessonId, row.order, row.vi, row.zh, row.tag, '[]', '[]');
  }
  db.close();
}

async function runLiveContent(ctx) {
  const { page, siteBase, apiPort, content, dataDir, stopApi } = ctx;
  console.log('web 练习题库实时读取后台内容');

  // 先整页加载一次：此时 App 已经在启动时把内容灌进全局模块，
  // 后面的 SPA 内跳转才能证明「进入练习页时自己重新拉内容」。
  await page.navigate(`${siteBase}/learn`);
  await page.waitFor('document.readyState === "complete"', { label: '学习页加载' });

  await check('后台改句子后进入课次练习页用新内容（不刷新页面）', async () => {
    const adminCookie = await adminLogin(apiPort);
    const target = content.sentences.find((item) => Array.isArray(item.exercises) && item.exercises.length > 0);
    assert.ok(target, '题库里应有带练习的句子');
    const newZh = '实时改过的句子';
    const updated = await fetch(`http://127.0.0.1:${apiPort}/api/admin/sentences/${target.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        lessonId: target.lessonId,
        vi: target.vi,
        zh: newZh,
        tag: target.tag,
        chunks: target.chunks ?? [],
        exercises: target.exercises ?? [],
      }),
    });
    assert.equal(updated.status, 200, '后台改句子失败');
    await spaNavigate(page, `/lesson/${target.lessonId}/practice`);
    await page.waitFor(`document.body.innerText.includes(${JSON.stringify(newZh)})`, {
      label: '课次练习页出现后台刚改的句子',
    });
    return target.id;
  });

  await check('/practice 的题目来自接口数据（后台数据换了立刻生效）', async () => {
    replacePracticeContent(dataDir, {
      vocabRows: [{ id: 'live-vocab', vi: 'trực tiếp mới', zh: '实时词条', pos: 'n' }],
    });
    await spaNavigate(page, '/learn');
    await spaNavigate(page, '/practice?mode=translate');
    await page.waitFor(`document.body.innerText.includes('实时词条')`, { label: '练习页出现接口里的新词条' });
    await page.typeInto('input', 'trực tiếp mới');
    await page.clickText('提交');
    await page.waitFor(`document.body.innerText.includes('✓ 答对了')`, { label: '用接口里的答案应判对' });
    return '词条实时生效';
  });

  await check('题库为空时练习页给出空态而不是白屏', async () => {
    replacePracticeContent(dataDir, {});
    await spaNavigate(page, '/learn');
    await spaNavigate(page, '/practice?mode=translate');
    await page.waitFor(`document.body.innerText.includes('题库还是空的')`, { label: '空题库给出空态提示' });
    const text = await page.text();
    assert.ok(!text.includes('第 1 /'), '空题库不应渲染题目');
    return '空态提示';
  });

  await check('内容接口不可用时练习页给出明确错误提示', async () => {
    stopApi();
    await spaNavigate(page, '/learn');
    await spaNavigate(page, '/practice?mode=translate');
    await page.waitFor(`document.body.innerText.includes('练习题加载失败')`, { label: '接口失败时显示错误提示' });
    const text = await page.text();
    assert.ok(text.includes('重试'), '错误提示应提供重试入口');
    assert.ok(!text.includes('第 1 /'), '接口失败时不应渲染题目');
    return '错误提示 + 重试';
  });
}

const GROUP_RUNNERS = {
  practice: (ctx) => runPractice(ctx.page, ctx.siteBase, ctx.vocabByZh),
  vocabulary: runVocabulary,
  'lesson-practice': runLessonPractice,
  pronunciation: runPronunciation,
  'live-content': runLiveContent,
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

    const ctx = { page, siteBase, content, vocabByZh, apiPort, sessionToken, dataDir, stopApi: () => api.stop() };
    for (const group of groups) {
      await GROUP_RUNNERS[group](ctx);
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
