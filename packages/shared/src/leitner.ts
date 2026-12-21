/**
 * 五盒 Leitner 间隔（天）：1 / 2 / 4 / 7 / 15。
 * 全仓库唯一的间隔算法实现，api / mobile-api / web / mobile 一律引用这里。
 */
export const LEITNER_INTERVAL_DAYS = [1, 2, 4, 7, 15] as const;

export type LeitnerBox = 1 | 2 | 3 | 4 | 5;
export type LeitnerGrade = 'again' | 'good';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 根据上次盒子编号与评分计算新盒子：good 逐级晋级（最高 5），again 降回 1。 */
export function nextLeitnerBox(previousBox: number | undefined, grade: LeitnerGrade): LeitnerBox {
  if (grade === 'again') return 1;
  return Math.min((previousBox ?? 0) + 1, 5) as LeitnerBox;
}

/** 盒子对应的复习间隔天数。 */
export function leitnerIntervalDays(box: LeitnerBox): number {
  return LEITNER_INTERVAL_DAYS[box - 1];
}

/** 返回到期时间戳（毫秒）。 */
export function leitnerDueAt(nowMs: number, box: LeitnerBox): number {
  return nowMs + leitnerIntervalDays(box) * DAY_MS;
}
