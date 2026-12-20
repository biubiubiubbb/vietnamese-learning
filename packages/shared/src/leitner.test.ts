import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LEITNER_INTERVAL_DAYS,
  leitnerDueAt,
  leitnerIntervalDays,
  nextLeitnerBox,
  type LeitnerBox,
} from './leitner';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 10);

test('good 评分让盒子逐级晋级并在 5 封顶，间隔依次为 1/2/4/7/15 天', () => {
  assert.deepEqual(LEITNER_INTERVAL_DAYS, [1, 2, 4, 7, 15]);

  const progression: LeitnerBox[] = [];
  let box = nextLeitnerBox(undefined, 'good');
  progression.push(box);
  for (let step = 0; step < 5; step += 1) {
    box = nextLeitnerBox(box, 'good');
    progression.push(box);
  }
  assert.deepEqual(progression, [1, 2, 3, 4, 5, 5]);

  const intervals = ([1, 2, 3, 4, 5] as const).map((each) => leitnerIntervalDays(each));
  assert.deepEqual(intervals, [1, 2, 4, 7, 15]);

  assert.equal(leitnerDueAt(NOW, 1), NOW + 1 * DAY_MS);
  assert.equal(leitnerDueAt(NOW, 5), NOW + 15 * DAY_MS);
});

test('again 评分把任意盒子降回 1，并按 1 天重新排期', () => {
  for (const previous of [1, 2, 3, 4, 5]) {
    assert.equal(nextLeitnerBox(previous, 'again'), 1);
  }
  assert.equal(leitnerDueAt(NOW, nextLeitnerBox(5, 'again')), NOW + 1 * DAY_MS);
});
