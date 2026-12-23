import assert from 'node:assert/strict';
import test from 'node:test';
import { dumpDom } from './smoke-web.mjs';

const COMPLETE_DOM = '<!DOCTYPE html><html><body><main>越语学堂 · 内容中后台</main></body></html>';
const WATCHDOG = 'Teardown watchdog expired; recording dump and terminating.';

test('dumpDom 接受退出码非零但已完整输出的 DOM', async () => {
  let calls = 0;
  const html = await dumpDom('/fake/chrome', 'http://example.test', '/tmp/profile', {
    attempts: 3,
    runner: async () => {
      calls += 1;
      throw Object.assign(new Error('Command failed'), { code: 2, stdout: COMPLETE_DOM, stderr: WATCHDOG });
    },
    sleep: async () => {},
  });
  assert.equal(html, COMPLETE_DOM);
  assert.equal(calls, 1);
});

test('dumpDom 不接受缺失结尾的截断 DOM', async () => {
  let calls = 0;
  const truncated = '<!DOCTYPE html><html><body><main>越语学堂';
  await assert.rejects(
    dumpDom('/fake/chrome', 'http://example.test', '/tmp/profile', {
      attempts: 3,
      runner: async () => {
        calls += 1;
        throw Object.assign(new Error('Command failed'), { code: 2, stdout: truncated, stderr: WATCHDOG });
      },
      sleep: async () => {},
    }),
    /Chrome 未输出完整 DOM/,
  );
  assert.equal(calls, 3);
});

test('dumpDom 不接受 Chrome 错误页或空白输出', async () => {
  for (const stdout of ['', '<html><body>ERR_CONNECTION_REFUSED</body></html>']) {
    await assert.rejects(
      dumpDom('/fake/chrome', 'http://example.test', '/tmp/profile', {
        attempts: 2,
        runner: async () => Object.assign(new Error('Command failed'), { code: 2, stdout, stderr: WATCHDOG }),
        sleep: async () => {},
      }),
      /Chrome 未输出完整 DOM/,
    );
  }
});

test('dumpDom 对可恢复的失败有限重试，重试成功才返回', async () => {
  let calls = 0;
  const html = await dumpDom('/fake/chrome', 'http://example.test', '/tmp/profile', {
    attempts: 3,
    runner: async () => {
      calls += 1;
      if (calls < 3) throw Object.assign(new Error('Chrome failed'), { code: 1, stdout: '', stderr: 'allocator' });
      return { stdout: COMPLETE_DOM, stderr: '' };
    },
    sleep: async () => {},
  });
  assert.equal(html, COMPLETE_DOM);
  assert.equal(calls, 3);
});

test('dumpDom 正常退出但 DOM 截断时仍失败', async () => {
  await assert.rejects(
    dumpDom('/fake/chrome', 'http://example.test', '/tmp/profile', {
      attempts: 2,
      runner: async () => ({ stdout: '<html><body>partial', stderr: '' }),
      sleep: async () => {},
    }),
    /Chrome 未输出完整 DOM/,
  );
});
