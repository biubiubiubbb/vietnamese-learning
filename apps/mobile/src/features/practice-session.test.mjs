import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPracticeSession,
  isPracticeCorrect,
  planPracticeGrades,
  PRACTICE_DICTATION,
  PRACTICE_TOTAL,
} from './practice-session.ts';

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const bundle = {
  units: [],
  pronunciation: [],
  vocab: Array.from({ length: 12 }, (_, i) => ({
    id: `v${i + 1}`,
    vi: i === 0 ? 'xin chào' : `tiếng việt ${i + 1}`,
    zh: `词汇${i + 1}`,
    pos: 'noun',
    tags: [],
  })),
  sentences: Array.from({ length: 12 }, (_, i) => ({
    id: `s${i + 1}`,
    lessonId: 'l1',
    order: i + 1,
    vi: i === 0 ? 'xin chào bạn' : `câu số ${i + 1}`,
    zh: `句子${i + 1}`,
    tag: 'statement',
  })),
};

test('一局 10 题：听写固定 5 句，五种题型都出现，同一内容不重复', () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const questions = buildPracticeSession(bundle, seeded(seed));
    assert.equal(questions.length, PRACTICE_TOTAL);
    assert.equal(questions.filter((q) => q.kind === 'dictation').length, PRACTICE_DICTATION);
    for (const kind of ['listen-v', 'listen-s', 'dictation', 'tone', 'zh-vi']) {
      assert.ok(questions.some((q) => q.kind === kind), `缺少题型 ${kind}`);
    }
    const ids = new Set(questions.map((q) => `${q.cardKind}:${q.cardItemId}`));
    assert.equal(ids.size, questions.length, '同一卡片在一局里出现了两次');
    assert.equal(new Set(questions.map((q) => q.id)).size, questions.length);
  }
});

test('选择题选项带正确项下标，补声调题展示去调字母且必须写出声调', () => {
  const questions = buildPracticeSession(bundle, seeded(7));
  const choices = questions.filter((q) => q.options);
  assert.ok(choices.length >= 2);
  for (const choice of choices) {
    assert.equal(choice.options.length, 4);
    assert.equal(choice.options[choice.answerIndex], choice.answerZh);
    assert.equal(new Set(choice.options).size, 4);
  }
  const tone = questions.find((q) => q.kind === 'tone');
  assert.equal(tone.check, 'exact');
  assert.notEqual(tone.display, tone.answerText, '补声调题面必须去掉声调');
  assert.ok(!/[àáảãạăâđêôơư]/i.test(tone.display), `补声调题面不该带声调：${tone.display}`);
  const dictation = questions.find((q) => q.kind === 'dictation');
  assert.equal(dictation.check, 'toneless');
  assert.equal(dictation.options, undefined);
  const zhVi = questions.find((q) => q.kind === 'zh-vi');
  assert.equal(zhVi.check, 'toneless');
  assert.equal(zhVi.display, zhVi.answerZh);
});

test('作答判定复用共享判分：选择题比下标，听写与中译越接受不带声调，补声调必须带声调', () => {
  const questions = buildPracticeSession(bundle, seeded(3));
  const choice = questions.find((q) => q.options);
  assert.equal(isPracticeCorrect(choice, { choiceIndex: choice.answerIndex }), true);
  assert.equal(isPracticeCorrect(choice, { choiceIndex: (choice.answerIndex + 1) % 4 }), false);
  assert.equal(isPracticeCorrect(choice, {}), false);

  const dictation = questions.find((q) => q.kind === 'dictation');
  assert.equal(isPracticeCorrect(dictation, { text: dictation.answerText }), true);
  assert.equal(isPracticeCorrect(dictation, { text: 'xin chao ban' }), false);

  const tone = questions.find((q) => q.kind === 'tone');
  assert.equal(isPracticeCorrect(tone, { text: tone.answerText }), true);
  assert.equal(isPracticeCorrect(tone, { text: tone.display }), false, '补声调题不写声调应判错');

  const zhVi = questions.find((q) => q.kind === 'zh-vi');
  assert.equal(isPracticeCorrect(zhVi, { text: zhVi.answerText }), true);
  const untoned = zhVi.answerText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  assert.equal(isPracticeCorrect(zhVi, { text: untoned }), true, '中译越应接受不带声调的输入');
});

test('计分口径：得分 = 答对数 / 总题数，答对晋级 good，答错回盒子 1 进待复习队列', () => {
  const questions = buildPracticeSession(bundle, seeded(11));
  const submissions = {};
  questions.forEach((q, i) => {
    if (i % 4 === 3) return; // 每 4 题错 1 题
    submissions[q.id] = q.options
      ? { choiceIndex: q.answerIndex }
      : { text: q.answerText };
  });
  const result = planPracticeGrades(questions, submissions);
  assert.equal(result.total, 10);
  assert.equal(result.correct, 8);
  assert.equal(result.wrong.length, 2);
  assert.equal(result.score, 0.8);
  assert.equal(result.grades.length, 10);
  for (const question of questions) {
    const plan = result.grades.find((g) => g.itemId === question.cardItemId && g.kind === question.cardKind);
    const isWrong = result.wrong.some((item) => item.id === question.id);
    assert.equal(plan.grade, isWrong ? 'again' : 'good');
  }
  // 没作答的题按答错处理。
  const empty = planPracticeGrades(questions, {});
  assert.equal(empty.correct, 0);
  assert.equal(empty.score, 0);
  assert.equal(empty.wrong.length, 10);
});
