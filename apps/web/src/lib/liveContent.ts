import type { Lesson, Sentence, SentenceExercise, Unit, VocabItem } from '../content/types';
import type { PronunciationData } from '../content/pronunciation';

/** 练习链路直接读取 /api/content 的返回结构，与 admin 后台编辑的数据同源。 */
export interface LiveContent {
  units: Unit[];
  lessons: Lesson[];
  vocab: VocabItem[];
  sentences: Sentence[];
  pronunciation: PronunciationData;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function parseLiveContent(payload: unknown): LiveContent {
  if (!isRecord(payload)) throw new Error('内容接口返回的数据格式不正确');
  const { units, lessons, vocab, sentences, pronunciation } = payload;
  if (!Array.isArray(units) || !Array.isArray(lessons) || !Array.isArray(vocab) || !Array.isArray(sentences)) {
    throw new Error('内容接口返回的数据缺少词条或句子');
  }
  if (!isRecord(pronunciation)) throw new Error('内容接口返回的数据缺少发音数据');
  return payload as unknown as LiveContent;
}

/** 拉取实时内容；接口失败或数据不合法一律抛错，调用方必须显式处理，不得回退静态常量。 */
export async function fetchLiveContent(url: string): Promise<LiveContent> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`内容接口返回 ${response.status}`);
  const payload: unknown = await response.json();
  return parseLiveContent(payload);
}

export function isEmptyContent(content: LiveContent): boolean {
  return content.vocab.length === 0 && content.sentences.length === 0;
}

export function lessonOfContent(content: LiveContent, lessonId: string | undefined): Lesson | undefined {
  if (!lessonId) return undefined;
  return content.lessons.find((lesson) => lesson.id === lessonId);
}

export function unitOfLessonInContent(content: LiveContent, lesson: Lesson): Unit | undefined {
  return content.units.find((unit) => unit.lessonIds.includes(lesson.id));
}

export function nextLessonInContent(content: LiveContent, lessonId: string): Lesson | null {
  const index = content.lessons.findIndex((lesson) => lesson.id === lessonId);
  if (index < 0 || index + 1 >= content.lessons.length) return null;
  return content.lessons[index + 1];
}

export function sentencesOfLessonInContent(content: LiveContent, lessonId: string): Sentence[] {
  return content.sentences
    .filter((sentence) => sentence.lessonId === lessonId)
    .sort((left, right) => left.order - right.order);
}

export function exercisesOfLessonInContent(content: LiveContent, lessonId: string): SentenceExercise[] {
  return sentencesOfLessonInContent(content, lessonId).flatMap((sentence) => sentence.exercises);
}
