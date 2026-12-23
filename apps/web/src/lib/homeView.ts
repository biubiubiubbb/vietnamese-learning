import type { Unit } from '@viet/shared/types';
import type { ProgressState } from '../lib/progress';export interface HomeView {
  mode: 'guest' | 'learning';
  nextLessonId?: string;
  allDone: boolean;
}/** 未登录先看第一课；登录后从未完成处继续，不虚构访客学习进度。 */
export function getHomeView(state: ProgressState, user: { username: string } | null, lessonIds: string[]): HomeView {
  const nextLessonId = lessonIds.find((id) => !state.completedLessons.includes(id)) ?? lessonIds[0];
  return {
    mode: user ? 'learning' : 'guest',
    nextLessonId,
    allDone: lessonIds.length > 0 && lessonIds.every((id) => state.completedLessons.includes(id)),
  };
}export function getGreeting(hour: number): string {
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}
/**
 * 首页「当前单元」：优先取包含下一课的单元，否则回退到第一个单元。
 * 后台可以清空（软删除）全部单元但仍有课程存在，此时必须返回 undefined，
 * 由调用方跳过单元区域，避免对 undefined 解引用导致首页白屏。
 */
export function selectCurrentUnit(units: Unit[], lessonId: string | undefined): Unit | undefined {
  if (!lessonId || units.length === 0) return undefined;
  return units.find((unit) => unit.lessonIds.includes(lessonId)) ?? units[0];
}
