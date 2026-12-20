import { leitnerDueAt, nextLeitnerBox } from '@viet/shared/leitner';
import type { ReviewCardDto, ReviewGrade, ReviewKind } from './types';

export { LEITNER_INTERVAL_DAYS } from '@viet/shared/leitner';

type StoredReviewCard = Pick<ReviewCardDto, 'kind' | 'itemId' | 'box' | 'dueAt'>;

export function gradeReviewCard(
  previous: StoredReviewCard | undefined,
  kind: ReviewKind,
  itemId: string,
  grade: ReviewGrade,
  now = new Date(),
): ReviewCardDto {
  const box = nextLeitnerBox(previous?.box, grade);
  const dueAt = new Date(leitnerDueAt(now.getTime(), box)).toISOString();
  return { kind, itemId, box, dueAt };
}

export function orderReviewItems<T extends StoredReviewCard>(
  cards: T[],
  allItemIds: string[],
  now = new Date(),
): string[] {
  const byId = new Map(cards.map((card) => [card.itemId, card]));
  const due = allItemIds
    .filter((itemId) => {
      const card = byId.get(itemId);
      return card && new Date(card.dueAt) <= now;
    })
    .sort((left, right) => new Date(byId.get(left)!.dueAt).getTime() - new Date(byId.get(right)!.dueAt).getTime());
  const fresh = allItemIds.filter((itemId) => !byId.has(itemId));
  return [...due, ...fresh];
}
