export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^[.!?,。！？，]+|[.!?,。！？，]+$/g, '')
    .replace(/\s+/g, ' ');
}

export function checkFill(input: string, answer: string, accept?: string[]): boolean {
  const norm = normalizeAnswer(input);
  if (norm === normalizeAnswer(answer)) return true;
  return (accept ?? []).some((a) => normalizeAnswer(a) === norm);
}

/** 去掉声调与 đ 的钩，用于「补全声调」的宽松比对。 */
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

/**
 * 判定输入答案。两种模式都按规范化后的文本比对，`toneless` 只用于提示「字母对、声调错」。
 */
export function checkAnswer(input: string, answer: string, _mode: 'exact' | 'toneless'): boolean {
  return checkFill(input, answer);
}
