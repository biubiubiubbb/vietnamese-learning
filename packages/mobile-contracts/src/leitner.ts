import type { ReviewCardDto, ReviewGrade, ReviewKind } from './types';

export const LEITNER_INTERVAL_DAYS = [1, 2, 4, 7, 15] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

type StoredReviewCard = Pick<ReviewCardDto, 'kind' | 'itemId' | 'box' | 'dueAt'>;

export function gradeReviewCard(
  previous: StoredReviewCard | undefined,
  kind: ReviewKind,
  itemId: string,
  grade: ReviewGrade,
  now = new Date(),
): ReviewCardDto {
  const box = grade === 'again' ? 1 : Math.min((previous?.box ?? 0) + 1, 5) as 1 | 2 | 3 | 4 | 5;
  const dueAt = new Date(now.getTime() + LEITNER_INTERVAL_DAYS[box - 1] * DAY_MS).toISOString();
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
