import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exercisesOfLessonInContent,
  fetchLiveContent,
  isEmptyContent,
  lessonOfContent,
  nextLessonInContent,
  parseLiveContent,
  sentencesOfLessonInContent,
  unitOfLessonInContent,
} from './liveContent.ts';

function emptyContent() {
  return {
    units: [],
    lessons: [],
    vocab: [],
    sentences: [],
    pronunciation: { alphabet: [], tones: [], consonantGroups: [], vowelGroups: [], minimalPairs: [], toneRules: [] },
  };
}

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => handler(url, init);
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test('内容接口返回 500 时抛错，不回退静态题库', async () => {
  await withFetch(
    () => new Response('{}', { status: 500 }),
    async () => {
      await assert.rejects(() => fetchLiveContent('http://example.test/api/content'), /内容接口返回 500/);
    },
  );
});

test('内容接口返回的数据缺少词条或句子时抛错', () => {
  assert.throws(() => parseLiveContent({ units: [], lessons: [], vocab: [], pronunciation: {} }), /缺少词条或句子/);
  assert.throws(() => parseLiveContent({ units: [], lessons: [], vocab: [], sentences: [], pronunciation: null }), /缺少发音数据/);
  assert.throws(() => parseLiveContent(null), /格式不正确/);
});

test('合法内容原样返回，题库全空时可识别为空态', async () => {
  const payload = emptyContent();
  await withFetch(
    () => Response.json(payload),
    async () => {
      const content = await fetchLiveContent('http://example.test/api/content');
      assert.deepEqual(content, payload);
      assert.equal(isEmptyContent(content), true);
    },
  );
  assert.equal(isEmptyContent({ ...payload, vocab: [{ id: 'v1', vi: 'xin chào', zh: '你好', pos: 'phrase' }] }), false);
});

test('课次筛选按 order 排序，并找出所属单元与下一课', () => {
  const content = {
    ...emptyContent(),
    units: [{ id: 'u1', level: 'A1', order: 1, title: '第一单元', subtitle: '', lessonIds: ['l1', 'l2'] }],
    lessons: [
      { id: 'l1', unitId: 'u1', order: 1, title: '第一课', goals: [], vocabIds: [], grammar: [], dialogues: [], exercises: [] },
      { id: 'l2', unitId: 'u1', order: 2, title: '第二课', goals: [], vocabIds: [], grammar: [], dialogues: [], exercises: [] },
    ],
    sentences: [
      { id: 's2', lessonId: 'l1', order: 2, vi: 'hai', zh: '二', tag: 'statement', chunks: [], exercises: [{ id: 'ex2', type: 'order', answer: [] }] },
      { id: 's1', lessonId: 'l1', order: 1, vi: 'một', zh: '一', tag: 'statement', chunks: [], exercises: [{ id: 'ex1', type: 'order', answer: [] }] },
      { id: 's3', lessonId: 'l2', order: 1, vi: 'ba', zh: '三', tag: 'statement', chunks: [], exercises: [] },
    ],
  };
  assert.deepEqual(sentencesOfLessonInContent(content, 'l1').map((item) => item.id), ['s1', 's2']);
  assert.deepEqual(exercisesOfLessonInContent(content, 'l1').map((item) => item.id), ['ex1', 'ex2']);
  const lesson = lessonOfContent(content, 'l1');
  assert.equal(lesson?.title, '第一课');
  assert.equal(unitOfLessonInContent(content, lesson)?.id, 'u1');
  assert.equal(nextLessonInContent(content, 'l1')?.id, 'l2');
  assert.equal(nextLessonInContent(content, 'l2'), null);
  assert.equal(lessonOfContent(content, undefined), undefined);
});
