/**
 * 判分纯函数的唯一实现：web 与 mobile 共用同一份，避免两端判分口径漂移。
 * 不依赖任何框架，可直接被前端与测试引用。
 */

/** 判分模式：exact 保留声调严格比对；toneless 接受用户输入不带声调。 */
export type AnswerCheckMode = 'exact' | 'toneless';

/** 归一大小写、首尾空白、首尾标点与连续空白；保留声调与内部标点。 */
export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^[.!?,。！？，]+|[.!?,。！？，]+$/g, '')
    .replace(/\s+/g, ' ');
}

/** 去掉声调与 đ 的钩，用于「不带声调也能判对」的宽松比对。 */
export function stripTones(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** 归一到判分用的键：exact 保留声调，toneless 去掉声调。 */
function answerKey(text: string, mode: AnswerCheckMode): string {
  return mode === 'toneless' ? stripTones(normalizeAnswer(text)) : normalizeAnswer(text);
}

/** 严格比对（归一后），支持 accept 备选答案。 */
export function checkFill(input: string, answer: string, accept?: string[]): boolean {
  const norm = normalizeAnswer(input);
  if (norm === normalizeAnswer(answer)) return true;
  return (accept ?? []).some((a) => normalizeAnswer(a) === norm);
}

/**
 * 按模式判分。
 * - exact：归一后严格比对，声调必须一致；
 * - toneless：去掉声调后比对，用户输入不带声调（如 xin chao 对 xin chào）也算对。
 * 两种模式都支持 accept 备选答案。
 */
export function checkAnswer(
  input: string,
  answer: string,
  mode: AnswerCheckMode = 'exact',
  accept?: string[],
): boolean {
  const key = answerKey(input, mode);
  if (key === answerKey(answer, mode)) return true;
  return (accept ?? []).some((a) => answerKey(a, mode) === key);
}

/**
 * 判分细节：既给出对错，也标出「字母对、声调不对」的情况。
 * 界面可以用它区分「完全答错」和「只差声调」。
 */
export function evaluateAnswer(
  input: string,
  answer: string,
  mode: AnswerCheckMode = 'exact',
  accept?: string[],
): { ok: boolean; toneMismatch: boolean } {
  const ok = checkAnswer(input, answer, mode, accept);
  const toneMismatch = !ok && stripTones(normalizeAnswer(input)) === stripTones(normalizeAnswer(answer));
  return { ok, toneMismatch };
}
