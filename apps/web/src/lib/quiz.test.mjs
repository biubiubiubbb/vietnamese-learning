import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAnswer, checkFill, normalizeAnswer, stripTones } from './quiz.ts';

test('stripTones 去掉声调符号、ă/â 的附加符号与 đ 的横杠，并归一大小写和空白', () => {
  // 六个声调：ngang / sắc / huyền / hỏi / ngã / nặng
  for (const toned of ['ma', 'má', 'mà', 'mả', 'mã', 'mạ']) {
    assert.equal(stripTones(toned), 'ma', `stripTones(${toned})`);
  }
  // ă / â 的 breve / circumflex 也属于组合符号，会一起去掉
  assert.equal(stripTones('mă'), 'ma');
  assert.equal(stripTones('mâ'), 'ma');
  // ơ / ư 的 horn 同样会被去掉
  assert.equal(stripTones('mơ'), 'mo');
  assert.equal(stripTones('mớ'), 'mo');
  assert.equal(stripTones('mư'), 'mu');
  assert.equal(stripTones('mứ'), 'mu');
  // đ / Đ → d / D → 小写 d
  assert.equal(stripTones('đ'), 'd');
  assert.equal(stripTones('Đ'), 'd');
  assert.equal(stripTones('Đi'), 'di');
  assert.equal(stripTones('đi'), 'di');
  // 大小写、首尾空白与连续空白归一
  assert.equal(stripTones('  XIN   CHÀO  '), 'xin chao');
  // 多音节整体去调
  assert.equal(stripTones('Tiếng Việt'), 'tieng viet');
  assert.equal(stripTones('Hà Nội.'), 'ha noi.');
  // 边界：stripTones 不去标点，也不动下划线
  assert.equal(stripTones('Xin chào!'), 'xin chao!');
  assert.equal(stripTones('Tiếng_việt'), 'tieng_viet');
  // 空串与纯空白
  assert.equal(stripTones(''), '');
  assert.equal(stripTones('   '), '');
});

test('normalizeAnswer 归一大小写、首尾空白、首尾标点与连续空白，保留声调与内部标点', () => {
  assert.equal(normalizeAnswer('  XIN   CHÀO  '), 'xin chào');
  assert.equal(normalizeAnswer('Xin chào!'), 'xin chào');
  assert.equal(normalizeAnswer('Xin chào.'), 'xin chào');
  assert.equal(normalizeAnswer('Xin chào, bạn!'), 'xin chào, bạn');
  assert.equal(normalizeAnswer('.xin chào...'), 'xin chào');
  assert.equal(normalizeAnswer('xin chào？'), 'xin chào');
  assert.equal(normalizeAnswer('xin chào，'), 'xin chào');
  assert.equal(normalizeAnswer('Hà   Nội'), 'hà nội');
  // 只去首尾标点，内部标点保留
  assert.equal(normalizeAnswer('xin, chào'), 'xin, chào');
  // 保留声调，不把 toned 与 toneless 混为一谈
  assert.equal(normalizeAnswer('xin chào'), 'xin chào');
  assert.notEqual(normalizeAnswer('xin chào'), normalizeAnswer('xin chao'));
  // NFC 归一：组合写法与预组合写法等价
  assert.equal(normalizeAnswer('xa\u0300'), normalizeAnswer('xà'));
  // 空串与标点-only
  assert.equal(normalizeAnswer(''), '');
  assert.equal(normalizeAnswer('  ...  '), '');
});

test('checkFill 精确比对（归一后）并支持 accept 备选答案', () => {
  assert.equal(checkFill('Xin chào', 'xin chào'), true);
  assert.equal(checkFill('  xin   chào!  ', 'xin chào'), true);
  assert.equal(checkFill('xin chao', 'xin chào'), false);
  // accept 列表：每个备选都独立归一
  assert.equal(checkFill('Xin chao', 'xin chào', ['Xin chao']), true);
  assert.equal(checkFill('Xin chao', 'xin chào', ['chao', 'Xin chao!']), true);
  assert.equal(checkFill('Xin chao', 'xin chào', ['khác']), false);
  assert.equal(checkFill('Xin chao', 'xin chào', []), false);
  // 部分正确不算对
  assert.equal(checkFill('xin', 'xin chào'), false);
  assert.equal(checkFill('xin chào bạn', 'xin chào'), false);
  // 空串边界
  assert.equal(checkFill('', ''), true);
  assert.equal(checkFill(' ', '.'), true);
  assert.equal(checkFill('', 'xin chào'), false);
});

test('checkAnswer 对 exact 与 toneless 两种模式都给出一致的对错判定', () => {
  // 多音节、带声调的完整拼写：归一后命中
  assert.equal(checkAnswer('  Xin chào! ', 'xin chào', 'exact'), true);
  assert.equal(checkAnswer('  Xin chào! ', 'xin chào', 'toneless'), true);
  assert.equal(checkAnswer('Hà   Nội.', 'hà nội', 'toneless'), true);
  // 全拼但漏声调：默认按错处理（toneless 模式也只用于提示「字母对、声调错」）
  assert.equal(checkAnswer('xin chao', 'xin chào', 'exact'), false);
  assert.equal(checkAnswer('xin chao', 'xin chào', 'toneless'), false);
  // 部分正确 / 多词 / 错词
  assert.equal(checkAnswer('xin', 'xin chào', 'exact'), false);
  assert.equal(checkAnswer('xin chào bạn', 'xin chào', 'exact'), false);
  assert.equal(checkAnswer('cảm ơn', 'xin chào', 'exact'), false);
  // 标点差异只忽略首尾
  assert.equal(checkAnswer('xin chào!', 'xin chào', 'exact'), true);
  assert.equal(checkAnswer('xin, chào', 'xin chào', 'exact'), false);
  // 大小写不敏感
  assert.equal(checkAnswer('XIN CHÀO', 'xin chào', 'exact'), true);
});
