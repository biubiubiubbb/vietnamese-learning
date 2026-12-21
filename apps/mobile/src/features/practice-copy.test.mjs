import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAnswer } from '@viet/shared/quiz';
import { TONELESS_HINT } from './practice-copy.ts';

test('练习页文案承诺「不带声调也能判对」，判分实现确实接受不带声调的答案', () => {
  assert.match(TONELESS_HINT, /不带声调/);
  assert.match(TONELESS_HINT, /xin chao/);
  // 文案里的例子必须真的判对：toneless 模式接受不带声调的输入
  assert.equal(checkAnswer('xin chao', 'xin chào', 'toneless'), true);
});

test('文案里的例子在 exact 模式下仍然判错，避免口径被悄悄放宽', () => {
  assert.equal(checkAnswer('xin chao', 'xin chào', 'exact'), false);
});
