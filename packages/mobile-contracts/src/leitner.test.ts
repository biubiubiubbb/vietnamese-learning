import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeReviewCard, orderReviewItems } from './leitner';

const NOW = new Date('2026-01-10T00:00:00.000Z');

test('good advances through the five Leitner boxes', () => {
  const first = gradeReviewCard(undefined, 'vocab', 'xin-chao', 'good', NOW);
  const fifth = gradeReviewCard({ ...first, box: 5 }, 'vocab', 'xin-chao', 'good', NOW);

  assert.equal(first.box, 1);
  assert.equal(first.dueAt, '2026-01-11T00:00:00.000Z');
  assert.equal(fifth.box, 5);
  assert.equal(fifth.dueAt, '2026-01-25T00:00:00.000Z');
});

test('again returns a review card to the first box', () => {
  const card = gradeReviewCard(
    { kind: 'sentence', itemId: 's-01', box: 4, dueAt: '2026-01-01T00:00:00.000Z' },
    'sentence',
    's-01',
    'again',
    NOW,
  );

  assert.equal(card.box, 1);
  assert.equal(card.dueAt, '2026-01-11T00:00:00.000Z');
});

test('orders due cards before unseen cards', () => {
  const cards = [
    { kind: 'vocab' as const, itemId: 'late', box: 2 as const, dueAt: '2026-01-09T00:00:00.000Z' },
    { kind: 'vocab' as const, itemId: 'early', box: 1 as const, dueAt: '2026-01-08T00:00:00.000Z' },
  ];

  assert.deepEqual(orderReviewItems(cards, ['new', 'late', 'early'], NOW), ['early', 'late', 'new']);
});
