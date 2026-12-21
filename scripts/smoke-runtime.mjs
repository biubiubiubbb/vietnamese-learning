import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT,
  freePort,
  removeTempDir,
  startProcess,
  stopAll,
  tempDir,
  waitForHttp,
} from './lib.mjs';

const ADMIN_PASSWORD = 'smoke-admin-pass-123';
const USER_PASSWORD = 'Passw0rd123';

function check(label, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  ok  ${label}`));
}

async function jsonOf(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`响应不是 JSON（${response.status}）：${text.slice(0, 200)}`);
  }
}

function assertContentIntegrity(content) {
  assert.ok(Array.isArray(content.units) && content.units.length > 0, 'units 为空');
  assert.ok(Array.isArray(content.vocab) && content.vocab.length > 0, 'vocab 为空');
  assert.ok(Array.isArray(content.sentences) && content.sentences.length > 0, 'sentences 为空');
  assert.ok(Array.isArray(content.pronunciation?.tones) && content.pronunciation.tones.length > 0, 'pronunciation.tones 为空');

  const unitIds = new Set(content.units.map((unit) => unit.id));
  const vocabIds = new Set(content.vocab.map((item) => item.id));
  const lessonIds = new Set();
  for (const unit of content.units) {
    for (const lesson of unit.lessons) {
      assert.equal(lesson.unitId, unit.id, `课程 ${lesson.id} 的 unitId 与所属单元不一致`);
      assert.ok(lessonIds.size === 0 || !lessonIds.has(lesson.id), `课程 ${lesson.id} 重复出现`);
      lessonIds.add(lesson.id);
      for (const vocabId of lesson.vocabIds ?? []) {
        assert.ok(vocabIds.has(vocabId), `课程 ${lesson.id} 引用了不存在的词条 ${vocabId}`);
      }
    }
  }
  for (const sentence of content.sentences) {
    assert.ok(lessonIds.has(sentence.lessonId), `句子 ${sentence.id} 引用了不存在的课程 ${sentence.lessonId}`);
  }
  for (const unit of content.units) {
    assert.ok(unitIds.has(unit.id));
  }
}

async function main() {
  const dataDir = tempDir('smoke-api');
  const apiPort = await freePort();
  const mobilePort = await freePort();
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const mobileBase = `http://127.0.0.1:${mobilePort}`;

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
  const processes = [api];
  let mobile;

  try {
    console.log('api 构建产物 (dist)');
    await waitForHttp(`${apiBase}/api/config`, { proc: api, label: 'api' });

    mobile = startProcess('mobile-api', process.execPath, ['apps/mobile-api/dist/index.js'], {
      env: {
        ...process.env,
        DATA_DIR: dataDir,
        PORT: String(mobilePort),
        JWT_SECRET: 'smoke-mobile-secret',
        NODE_ENV: 'test',
      },
    });
    processes.push(mobile);

    await check('GET /api/config 返回默认配置', async () => {
      const response = await fetch(`${apiBase}/api/config`);
      assert.equal(response.status, 200);
      const config = await jsonOf(response);
      assert.equal(config.defaultVoice, 'female');
      assert.equal(config.customerSessionDays, 30);
    });

    let content;
    await check('GET /api/content 返回完整且引用自洽的内容', async () => {
      const response = await fetch(`${apiBase}/api/content`);
      assert.equal(response.status, 200);
      content = await jsonOf(response);
      assert.ok(content.units.length > 0, '单元数为空');
      assert.ok(Array.isArray(content.lessons) && content.lessons.length > 0);
      assertContentIntegrity({ ...content, units: content.units.map((unit) => ({ ...unit, lessons: content.lessons.filter((lesson) => lesson.unitId === unit.id) })) });
      assert.equal(content.pronunciation.tones.length, 6);
    });

    await check('客户账号注册 / 登录态 / 进度写入与读取', async () => {
      const register = await fetch(`${apiBase}/api/account/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'smoke_user', password: USER_PASSWORD }),
      });
      assert.equal(register.status, 201);
      const cookie = register.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
      assert.ok(cookie.includes('user_session='), '注册后应下发会话 Cookie');

      const headers = { 'Content-Type': 'application/json', Cookie: cookie };
      const me = await jsonOf(await fetch(`${apiBase}/api/account/me`, { headers }));
      assert.equal(me.user.username, 'smoke_user');

      const lessonId = content.lessons[0].id;
      const vocabId = content.vocab[0].id;
      assert.equal((await fetch(`${apiBase}/api/account/progress/lesson`, {
        method: 'POST', headers, body: JSON.stringify({ lessonId }),
      })).status, 200);
      assert.equal((await fetch(`${apiBase}/api/account/progress/score`, {
        method: 'POST', headers, body: JSON.stringify({ lessonId, correct: 2, total: 3 }),
      })).status, 200);
      const card = await jsonOf(await fetch(`${apiBase}/api/account/progress/card`, {
        method: 'POST', headers, body: JSON.stringify({ kind: 'vocab', itemId: vocabId, grade: 'good' }),
      }));
      assert.equal(card.card.box, 1);

      const progress = await jsonOf(await fetch(`${apiBase}/api/account/progress`, { headers }));
      assert.ok(progress.completedLessons.includes(lessonId));
      assert.equal(progress.scores[lessonId].correct, 2);
      assert.equal(progress.cards[vocabId].box, 1);
    });

    await check('管理员登录与后台总览', async () => {
      const login = await fetch(`${apiBase}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: ADMIN_PASSWORD }),
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
      const overview = await jsonOf(await fetch(`${apiBase}/api/admin/overview`, { headers: { Cookie: cookie } }));
      assert.equal(overview.counts.units, content.units.length);
      assert.equal(overview.counts.lessons, content.lessons.length);
      assert.ok(overview.audio.ready > 0, '音频尚未就绪');
    });

    await check('音频索引指向可播放的真实音频字节', async () => {
      const index = await jsonOf(await fetch(`${apiBase}/api/audio/index`));
      const entries = Object.values(index);
      assert.ok(entries.length > 0, '音频索引为空');
      const firstPath = Object.values(entries[0])[0];
      const audio = await fetch(`${apiBase}${firstPath}`);
      assert.equal(audio.status, 200);
      const bytes = new Uint8Array(await audio.arrayBuffer());
      assert.ok(bytes.length > 1000, `音频字节过小：${bytes.length}`);
    });

    console.log('mobile-api 构建产物 (dist)');
    await waitForHttp(`${mobileBase}/api/v1/auth/login`, { proc: mobile, label: 'mobile-api' });

    let accessToken;
    let refreshToken;
    await check('POST /api/v1/auth/register 返回会话', async () => {
      const response = await fetch(`${mobileBase}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'smoke_mobile', password: USER_PASSWORD }),
      });
      assert.equal(response.status, 201);
      const session = await jsonOf(response);
      assert.ok(session.accessToken && session.refreshToken);
      assert.equal(session.account.username, 'smoke_mobile');
      accessToken = session.accessToken;
      refreshToken = session.refreshToken;
    });

    const authHeaders = () => ({ Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' });

    let mobileContent;
    await check('GET /api/v1/content 与 /api/content 同源且字段符合移动端契约', async () => {
      const response = await fetch(`${mobileBase}/api/v1/content`, { headers: authHeaders() });
      assert.equal(response.status, 200);
      mobileContent = await jsonOf(response);
      assertContentIntegrity(mobileContent);
      assert.equal(mobileContent.units.length, content.units.length);
      assert.equal(mobileContent.vocab.length, content.vocab.length);
      assert.equal(mobileContent.sentences.length, content.sentences.length);
      assert.equal(mobileContent.units[0].lessons[0].estimatedMinutes > 0, true);
      assert.equal(typeof mobileContent.units[0].lessons[0].goals[0], 'string');
      assert.ok(Object.keys(mobileContent.units[0]).includes('subtitle'));
      const tone = mobileContent.pronunciation.tones[0];
      assert.equal(typeof tone.name, 'string');
      assert.ok(typeof tone.example?.vi === 'string' && tone.example.vi.length > 0, `声调示例缺少 example.vi：${JSON.stringify(tone).slice(0, 120)}`);
      assert.ok(typeof tone.example?.zh === 'string' && tone.example.zh.length > 0, `声调示例缺少 example.zh：${JSON.stringify(tone).slice(0, 120)}`);
      const pair = mobileContent.pronunciation.minimalPairs[0];
      assert.ok(Array.isArray(pair.pair) && pair.pair.length > 0, '最小对立项缺少 pair 数组');
    });

    await check('GET /api/v1/content/lessons/:id 句子分块为结构化对象', async () => {
      const lessonId = mobileContent.units[0].lessons[0].id;
      const response = await fetch(`${mobileBase}/api/v1/content/lessons/${lessonId}`, { headers: authHeaders() });
      assert.equal(response.status, 200);
      const detail = await jsonOf(response);
      assert.ok(detail.sentences.length > 0);
      const chunk = detail.sentences[0].chunks[0];
      assert.equal(typeof chunk.vi, 'string');
      assert.equal(typeof chunk.zh, 'string');
      assert.equal(typeof chunk.role, 'string');
    });

    await check('移动端进度写入与读取', async () => {
      const lessonId = mobileContent.units[0].lessons[0].id;
      const vocabId = mobileContent.vocab[0].id;
      assert.equal((await fetch(`${mobileBase}/api/v1/progress/lessons/${lessonId}/complete`, {
        method: 'POST', headers: authHeaders(),
      })).status, 200);
      assert.equal((await fetch(`${mobileBase}/api/v1/progress/lessons/${lessonId}/score`, {
        method: 'PUT', headers: authHeaders(), body: JSON.stringify({ correct: 1, total: 2 }),
      })).status, 200);
      const graded = await jsonOf(await fetch(`${mobileBase}/api/v1/progress/cards/vocab/${vocabId}/grade`, {
        method: 'POST', headers: authHeaders(), body: JSON.stringify({ grade: 'good' }),
      }));
      assert.equal(graded.card.box, 1);

      const progress = await jsonOf(await fetch(`${mobileBase}/api/v1/progress`, { headers: authHeaders() }));
      assert.ok(progress.completedLessonIds.includes(lessonId));
      assert.equal(progress.scores[lessonId].correct, 1);
      assert.ok(progress.reviewCards.some((card) => card.itemId === vocabId && card.box === 1));
    });

    await check('移动端音频索引指向可播放的真实音频字节', async () => {
      const index = await jsonOf(await fetch(`${mobileBase}/api/v1/audio/index`, { headers: authHeaders() }));
      const entries = Object.values(index.index ?? {});
      assert.ok(entries.length > 0, '音频索引为空');
      const audioPath = Object.values(entries[0])[0];
      const audio = await fetch(`${mobileBase}${audioPath}`, { headers: authHeaders() });
      assert.equal(audio.status, 200);
      const bytes = new Uint8Array(await audio.arrayBuffer());
      assert.ok(bytes.length > 1000, `音频字节过小：${bytes.length}`);
    });

    await check('refresh token 轮换并拦截复用', async () => {
      const refresh = await fetch(`${mobileBase}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      assert.equal(refresh.status, 200);
      const session = await jsonOf(refresh);
      assert.notEqual(session.refreshToken, refreshToken);

      const reused = await fetch(`${mobileBase}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      assert.equal(reused.status, 401);
      const body = await jsonOf(reused);
      assert.equal(body.error.code, 'token_reused');
    });

    await check('同一账号在 web 与 mobile-api 互通：登录、进度互读、登出与刷新失效', async () => {
      const username = 'cross_user';
      const register = await fetch(`${apiBase}/api/account/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: USER_PASSWORD }),
      });
      assert.equal(register.status, 201, 'web 注册应成功');
      const cookie = register.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
      const webHeaders = { 'Content-Type': 'application/json', Cookie: cookie };

      const login = await fetch(`${mobileBase}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: USER_PASSWORD }),
      });
      assert.equal(login.status, 200, '移动端应能用 web 注册的账号登录');
      const session = await jsonOf(login);
      assert.equal(session.account.username, username);
      const mobileHeaders = { Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' };

      const lessonId = content.lessons[0].id;
      const mobileVocabId = content.vocab[0].id;
      assert.equal((await fetch(`${mobileBase}/api/v1/progress/lessons/${lessonId}/complete`, {
        method: 'POST', headers: mobileHeaders,
      })).status, 200);
      assert.equal((await fetch(`${mobileBase}/api/v1/progress/cards/vocab/${mobileVocabId}/grade`, {
        method: 'POST', headers: mobileHeaders, body: JSON.stringify({ grade: 'good' }),
      })).status, 200);

      const webProgress = await jsonOf(await fetch(`${apiBase}/api/account/progress`, { headers: webHeaders }));
      assert.ok(webProgress.completedLessons.includes(lessonId), 'web 应读到移动端写的已学课次');
      assert.ok(webProgress.cards[mobileVocabId], 'web 应读到移动端写的复习卡片');

      const webVocabId = content.vocab[1].id;
      assert.equal((await fetch(`${apiBase}/api/account/progress/card`, {
        method: 'POST', headers: webHeaders, body: JSON.stringify({ kind: 'vocab', itemId: webVocabId, grade: 'good' }),
      })).status, 200);
      const mobileProgress = await jsonOf(await fetch(`${mobileBase}/api/v1/progress`, { headers: mobileHeaders }));
      assert.ok(mobileProgress.completedLessonIds.includes(lessonId), '移动端应读到 web 账号的已学课次');
      assert.ok(
        mobileProgress.reviewCards.some((card) => card.itemId === webVocabId),
        '移动端应读到 web 写的复习卡片',
      );

      assert.equal((await fetch(`${mobileBase}/api/v1/auth/logout`, {
        method: 'POST', headers: mobileHeaders, body: JSON.stringify({ refreshToken: session.refreshToken }),
      })).status, 200);
      const afterLogout = await fetch(`${mobileBase}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      });
      assert.equal(afterLogout.status, 401, '登出后旧 refresh token 应失效');
    });
    await check('未携带 token 时受保护接口返回 401', async () => {
      const response = await fetch(`${mobileBase}/api/v1/content`);
      assert.equal(response.status, 401);
    });
  } finally {
    stopAll(processes);
    await new Promise((resolve) => setTimeout(resolve, 200));
    removeTempDir(dataDir);
  }

  console.log('runtime smoke 通过');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
