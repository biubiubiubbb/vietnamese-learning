/**
 * 移动端练习局的纯逻辑：出题、判分与计分口径。
 * 判分本身复用 @viet/shared/quiz（与 web 同一份），这里只负责出题与计分编排。
 * 不依赖 React，可直接被单测覆盖。
 */
import type { ContentBundleDto, ReviewGrade, ReviewKind } from '@viet/mobile-contracts';
import { checkAnswer, stripTones } from '@viet/shared/quiz';

export type PracticeKindId = 'listen-v' | 'listen-s' | 'dictation' | 'tone' | 'zh-vi';

export type PracticeQuestion = {
  id: string;
  kind: PracticeKindId;
  kindLabel: string;
  prompt: string;
  /** 需要播放的越南语文本（听题）。 */
  audio?: string;
  /** 题面上直接展示的内容（去调字母或中文）。 */
  display?: string;
  /** 题面补充说明。 */
  sub?: string;
  /** 选择题的选项（中文意思）。 */
  options?: string[];
  /** 选择题正确项的下标。 */
  answerIndex?: number;
  /** 正确答案（越南语原文）。 */
  answerText: string;
  /** 正确答案的中文释义。 */
  answerZh: string;
  /** 判分模式：补声调必须写出声调（exact），其余输入题接受不带声调（toneless）。 */
  check: 'exact' | 'toneless';
  /** 计入 Leitner 复习卡的类型与条目 id。 */
  cardKind: ReviewKind;
  cardItemId: string;
};

/** 一局的作答记录：选择题记选项下标，输入题记文本。 */
export type PracticeSubmission = { choiceIndex?: number; text?: string };

export type PracticeGradePlan = { kind: ReviewKind; itemId: string; grade: ReviewGrade };

export type PracticeResult = {
  correct: number;
  total: number;
  /** 得分 = 答对数 / 总题数。 */
  score: number;
  /** 复习卡评分计划：答对晋级（good），答错回到盒子 1（again）。 */
  grades: PracticeGradePlan[];
  /** 答错的题目，进入待复习队列。 */
  wrong: PracticeQuestion[];
};

export const PRACTICE_KIND_LABELS: Record<PracticeKindId, string> = {
  'listen-v': '听词选义',
  'listen-s': '听句选中文',
  dictation: '五句听写',
  tone: '补声调',
  'zh-vi': '中译越',
};

/** 一局的题量：听写 5 句，其余题型随机补足到 10 题。 */
export const PRACTICE_TOTAL = 10;
export const PRACTICE_DICTATION = 5;

function sample<T>(items: T[], n: number, random: () => number): T[] {
  const pool = [...items];
  const picked: T[] = [];
  while (picked.length < n && pool.length > 0) {
    const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
    picked.push(pool.splice(index, 1)[0]);
  }
  return picked;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 选择题选项：正确释义 + 3 个干扰释义，打乱后返回正确项下标。 */
export function buildChoiceOptions(
  answerZh: string,
  distractors: string[],
  random: () => number = Math.random,
): { options: string[]; answerIndex: number } {
  const unique = [answerZh, ...distractors.filter((item) => item !== answerZh)].slice(0, 4);
  while (unique.length < 4) unique.push(`${answerZh}（备选 ${unique.length}）`);
  const options = shuffle(unique, random);
  return { options, answerIndex: options.indexOf(answerZh) };
}

/**
 * 出一局 10 题：5 句听写 + 其余四类（听词选义 / 听句选中文 / 补声调 / 中译越）随机分配，
 * 每类至少 1 题，同一条内容在一局里只出现一次。
 */
export function buildPracticeSession(
  bundle: ContentBundleDto,
  random: () => number = Math.random,
): PracticeQuestion[] {
  const used = new Set<string>();
  const takeVocab = (n: number) =>
    sample(bundle.vocab.filter((item) => !used.has(`vocab:${item.id}`)), n, random).map((item) => {
      used.add(`vocab:${item.id}`);
      return item;
    });
  const takeSentences = (n: number) =>
    sample(bundle.sentences.filter((item) => !used.has(`sentence:${item.id}`)), n, random).map((item) => {
      used.add(`sentence:${item.id}`);
      return item;
    });
  const questions: PracticeQuestion[] = [];
  // 5 句听写。
  for (const sentence of takeSentences(PRACTICE_DICTATION)) {
    questions.push({
      id: `dictation:${sentence.id}`,
      kind: 'dictation',
      kindLabel: PRACTICE_KIND_LABELS.dictation,
      prompt: '听写句子：把听到的越南语写下来',
      audio: sentence.vi,
      answerText: sentence.vi,
      answerZh: sentence.zh,
      check: 'toneless',
      cardKind: 'sentence',
      cardItemId: sentence.id,
    });
  }
  // 其余题型：四类至少各 1 题，多出的 1 题随机给其中一类。
  const otherKinds: PracticeKindId[] = ['listen-v', 'listen-s', 'tone', 'zh-vi'];
  const extra = Math.floor(random() * otherKinds.length);
  for (const [index, kind] of otherKinds.entries()) {
    const count = index === extra ? 2 : 1;
    if (kind === 'listen-v' || kind === 'tone') {
      for (const vocab of takeVocab(count)) {
        const distractors = sample(
          bundle.vocab.filter((item) => item.id !== vocab.id && item.zh !== vocab.zh),
          3,
          random,
        ).map((item) => item.zh);
        const { options, answerIndex } = buildChoiceOptions(vocab.zh, distractors, random);
        questions.push(
          kind === 'listen-v'
            ? {
                id: `listen-v:${vocab.id}`,
                kind,
                kindLabel: PRACTICE_KIND_LABELS[kind],
                prompt: '听读音，选出中文释义',
                audio: vocab.vi,
                options,
                answerIndex,
                answerText: vocab.vi,
                answerZh: vocab.zh,
                check: 'exact',
                cardKind: 'vocab',
                cardItemId: vocab.id,
              }
            : {
                id: `tone:${vocab.id}`,
                kind,
                kindLabel: PRACTICE_KIND_LABELS[kind],
                prompt: '补全声调：把下面这串字母写回带声调的越南语',
                display: stripTones(vocab.vi),
                sub: `意思：${vocab.zh}`,
                answerText: vocab.vi,
                answerZh: vocab.zh,
                check: 'exact',
                cardKind: 'vocab',
                cardItemId: vocab.id,
              },
        );
      }
      continue;
    }
    for (const sentence of takeSentences(count)) {
      const distractors = sample(
        bundle.sentences.filter((item) => item.id !== sentence.id && item.zh !== sentence.zh),
        3,
        random,
      ).map((item) => item.zh);
      const { options, answerIndex } = buildChoiceOptions(sentence.zh, distractors, random);
      questions.push(
        kind === 'listen-s'
          ? {
              id: `listen-s:${sentence.id}`,
              kind,
              kindLabel: PRACTICE_KIND_LABELS[kind],
              prompt: '听句子，选出中文意思',
              audio: sentence.vi,
              options,
              answerIndex,
              answerText: sentence.vi,
              answerZh: sentence.zh,
              check: 'exact',
              cardKind: 'sentence',
              cardItemId: sentence.id,
            }
          : {
              id: `zh-vi:${sentence.id}`,
              kind,
              kindLabel: PRACTICE_KIND_LABELS[kind],
              prompt: '看中文，写出越南语',
              display: sentence.zh,
              answerText: sentence.vi,
              answerZh: sentence.zh,
              check: 'toneless',
              cardKind: 'sentence',
              cardItemId: sentence.id,
            },
      );
    }
  }
  return questions;
}

/** 选择题按选项下标判定，输入题复用共享判分（exact / toneless）。 */
export function isPracticeCorrect(
  question: PracticeQuestion,
  submission: PracticeSubmission,
): boolean {
  if (question.options) {
    return (
      submission.choiceIndex !== undefined && submission.choiceIndex === question.answerIndex
    );
  }
  return checkAnswer(submission.text ?? '', question.answerText, question.check);
}

/**
 * 计分与复习卡评分计划：
 * 得分 = 答对数 / 总题数；答对晋级（good），答错回到盒子 1（again）并进入待复习队列。
 */
export function planPracticeGrades(
  questions: PracticeQuestion[],
  submissions: Record<string, PracticeSubmission>,
): PracticeResult {
  const grades: PracticeGradePlan[] = [];
  const wrong: PracticeQuestion[] = [];
  let correct = 0;
  for (const question of questions) {
    const submission = submissions[question.id];
    const ok = submission ? isPracticeCorrect(question, submission) : false;
    if (ok) correct += 1;
    else wrong.push(question);
    grades.push({
      kind: question.cardKind,
      itemId: question.cardItemId,
      grade: ok ? 'good' : 'again',
    });
  }
  const total = questions.length;
  return { correct, total, score: total === 0 ? 0 : correct / total, grades, wrong };
}
