import type {
  AudioAssetsRow,
  LessonsRow,
  MobileCardsRow,
  MobileLessonCompletionRow,
  MobileLessonScoresRow,
  MobileRefreshTokensRow,
  MobileUsersRow,
  PronunciationRow,
  SentencesRow,
  UnitsRow,
  VocabRow,
} from '@viet/shared/server/db-schema';
export type { PronunciationRow, VocabRow };

export type FieldType = 'string' | 'number' | 'bytes' | 'string?' | 'number?' | 'bytes?';
export type Schema<T> = { [K in keyof T]: FieldType };

/** 一处非法字段的结构化描述，供体检脚本输出表名、主键、字段、实际值与期望。 */
export interface RowIssue {
  context: string;
  field: string | null;
  actual: string;
  expected: string;
}

export class RowParseError extends Error {
  readonly issue: RowIssue;

  constructor(issue: RowIssue, message: string) {
    super(message);
    this.name = 'RowParseError';
    this.issue = issue;
  }
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (value instanceof Uint8Array) return 'bytes';
  return typeof value;
}

/** 在数据库边界把一行原始数据解析为目标行类型；字段缺失或类型不符直接抛错。 */
export function parseRow<T>(value: unknown, context: string, schema: Schema<T>): T {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RowParseError(
      { context, field: null, actual: describe(value), expected: '数据库行对象' },
      `${context}: 期望数据库行对象，实际为 ${describe(value)}`,
    );
  }
  const record = value as Record<string, unknown>;
  const parsed: Record<string, unknown> = {};
  for (const key of Object.keys(schema) as Array<keyof T & string>) {
    const spec = schema[key];
    const optional = spec.endsWith('?');
    const base = optional ? spec.slice(0, -1) : spec;
    const field = record[key];
    if (field === null || field === undefined) {
      if (optional) {
        parsed[key] = null;
        continue;
      }
      throw new RowParseError(
        { context, field: key, actual: describe(field), expected: `${base}（非空）` },
        `${context}: 字段 ${key} 缺失或为 null`,
      );
    }
    if (base === 'string') {
      if (typeof field !== 'string') {
        throw new RowParseError(
          { context, field: key, actual: describe(field), expected: base },
          `${context}: 字段 ${key} 应为 ${base}，实际为 ${describe(field)}`,
        );
      }
    } else if (base === 'number') {
      if (typeof field !== 'number' || !Number.isFinite(field)) {
        throw new RowParseError(
          { context, field: key, actual: describe(field), expected: base },
          `${context}: 字段 ${key} 应为 ${base}，实际为 ${describe(field)}`,
        );
      }
    } else if (!(field instanceof Uint8Array)) {
      throw new RowParseError(
        { context, field: key, actual: describe(field), expected: base },
        `${context}: 字段 ${key} 应为二进制数据，实际为 ${describe(field)}`,
      );
    }
    parsed[key] = field;
  }
  return parsed as T;
}

export function requireRow<T>(value: T | undefined, context: string): T {
  if (value === undefined) throw new Error(`${context}: 记录不存在`);
  return value;
}

export function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  context: string,
  field: string | null = null,
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new RowParseError(
      { context, field, actual: JSON.stringify(value), expected: allowed.join(' | ') },
      `${context}: 非法取值 ${JSON.stringify(value)}，允许：${allowed.join(', ')}`,
    );
  }
  return value as T;
}

export const CONTENT_LEVELS = ['A1', 'A2'] as const;
export const PARTS_OF_SPEECH = [
  'n',
  'v',
  'adj',
  'adv',
  'pron',
  'num',
  'clf',
  'prep',
  'conj',
  'part',
  'phrase',
] as const;
export const SENTENCE_TAGS = ['statement', 'question', 'negative', 'request', 'exclaim'] as const;
export const CHUNK_ROLES = ['subject', 'predicate', 'object', 'modifier', 'time', 'place', 'particle'] as const;

function parseJsonValue(value: unknown, context: string, field: string | null = null): unknown {
  if (typeof value !== 'string') {
    throw new RowParseError(
      { context, field, actual: describe(value), expected: 'JSON 字符串' },
      `${context}: 期望 JSON 字符串，实际为 ${describe(value)}`,
    );
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new RowParseError(
      { context, field, actual: '无法解析的 JSON', expected: '合法 JSON' },
      `${context}: JSON 解析失败`,
    );
  }
}

export function parseJson<T>(value: unknown, context: string, field: string | null = null): T {
  return parseJsonValue(value, context, field) as T;
}

export function parseJsonArray<T>(value: unknown, context: string, field: string | null = null): T[] {
  const parsed = parseJsonValue(value, context, field);
  if (!Array.isArray(parsed)) {
    throw new RowParseError(
      { context, field, actual: describe(parsed), expected: 'JSON 数组' },
      `${context}: 期望 JSON 数组，实际为 ${describe(parsed)}`,
    );
  }
  return parsed as T[];
}

export function parseStringArray(value: unknown, context: string, field: string | null = null): string[] {
  const parsed = parseJsonArray<unknown>(value, context, field);
  if (!parsed.every((item) => typeof item === 'string')) {
    throw new RowParseError(
      { context, field, actual: '含非字符串元素', expected: '字符串数组' },
      `${context}: 期望字符串数组`,
    );
  }
  return parsed as string[];
}

function schemaOf<T>(schema: Schema<T>): Schema<T> {
  return schema;
}

/* ---------- 内容表 ---------- */

export type UnitRow = UnitsRow;

const UNIT_SCHEMA = schemaOf<UnitRow>({
  id: 'string',
  level: 'string',
  sort_order: 'number',
  title: 'string',
  subtitle: 'string',
  deleted_at: 'number?',
});

export function parseUnitRow(value: unknown): UnitRow {
  const row = parseRow<UnitRow>(value, 'units', UNIT_SCHEMA);
  oneOf(row.level, CONTENT_LEVELS, 'units', 'level');
  return row;
}

export type LessonRow = LessonsRow;

const LESSON_SCHEMA = schemaOf<LessonRow>({
  id: 'string',
  unit_id: 'string',
  sort_order: 'number',
  title: 'string',
  goals: 'string',
  vocab_ids: 'string',
  grammar: 'string',
  dialogues: 'string',
  exercises: 'string',
  deleted_at: 'number?',
});

export function parseLessonRow(value: unknown): LessonRow {
  const row = parseRow<LessonRow>(value, 'lessons', LESSON_SCHEMA);
  parseStringArray(row.goals, 'lessons', 'goals');
  parseStringArray(row.vocab_ids, 'lessons', 'vocab_ids');
  parseJsonArray<unknown>(row.grammar, 'lessons', 'grammar');
  parseJsonArray<unknown>(row.dialogues, 'lessons', 'dialogues');
  parseJsonArray<unknown>(row.exercises, 'lessons', 'exercises');
  return row;
}

// VocabRow 来自 @viet/shared/server/db-schema，见文件顶部再导出

const VOCAB_SCHEMA = schemaOf<VocabRow>({
  id: 'string',
  vi: 'string',
  zh: 'string',
  pos: 'string',
  han_viet: 'string?',
  example_vi: 'string?',
  example_zh: 'string?',
  note: 'string?',
  tags: 'string',
  deleted_at: 'number?',
});

export function parseVocabRow(value: unknown): VocabRow {
  const row = parseRow<VocabRow>(value, 'vocab', VOCAB_SCHEMA);
  oneOf(row.pos, PARTS_OF_SPEECH, 'vocab', 'pos');
  parseStringArray(row.tags, 'vocab', 'tags');
  return row;
}

export type SentenceRow = SentencesRow;

const SENTENCE_SCHEMA = schemaOf<SentenceRow>({
  id: 'string',
  lesson_id: 'string',
  sort_order: 'number',
  vi: 'string',
  zh: 'string',
  tag: 'string',
  chunks: 'string',
  note: 'string?',
  exercises: 'string',
  deleted_at: 'number?',
});

export function parseSentenceRow(value: unknown): SentenceRow {
  const row = parseRow<SentenceRow>(value, 'sentences', SENTENCE_SCHEMA);
  oneOf(row.tag, SENTENCE_TAGS, 'sentences', 'tag');
  parseJsonArray<unknown>(row.chunks, 'sentences', 'chunks').forEach((item, index) => {
    const chunk = parseRow<{ vi: string; zh: string; role: string; vocabId: string | null }>(
      item,
      `sentences.chunks[${index}]`,
      { vi: 'string', zh: 'string', role: 'string', vocabId: 'string?' },
    );
    oneOf(chunk.role, CHUNK_ROLES, 'sentences', 'chunks.role');
  });
  parseJsonArray<unknown>(row.exercises, 'sentences', 'exercises');
  return row;
}

// PronunciationRow 来自 @viet/shared/server/db-schema，见文件顶部再导出

const PRONUNCIATION_SCHEMA = schemaOf<PronunciationRow>({ key: 'string', payload: 'string' });

export function parsePronunciationRow(value: unknown): PronunciationRow {
  const row = parseRow<PronunciationRow>(value, 'pronunciation', PRONUNCIATION_SCHEMA);
  parseJsonArray<unknown>(row.payload, 'pronunciation', 'payload');
  return row;
}

/* ---------- 音频表（只读） ---------- */

export type AudioIndexRow = Pick<AudioAssetsRow, 'id' | 'text' | 'voice'>;

const AUDIO_INDEX_SCHEMA = schemaOf<AudioIndexRow>({ id: 'number', text: 'string', voice: 'string' });

export function parseAudioIndexRow(value: unknown): AudioIndexRow {
  return parseRow<AudioIndexRow>(value, 'audio_assets', AUDIO_INDEX_SCHEMA);
}

export type AudioBytesRow = Pick<AudioAssetsRow, 'data' | 'mime'>;

const AUDIO_BYTES_SCHEMA = schemaOf<AudioBytesRow>({ data: 'bytes', mime: 'string' });

export function parseAudioBytesRow(value: unknown): AudioBytesRow {
  return parseRow<AudioBytesRow>(value, 'audio_assets', AUDIO_BYTES_SCHEMA);
}

/* ---------- 移动端用户与进度表 ---------- */

export type MobileUserRow = MobileUsersRow;

const MOBILE_USER_SCHEMA = schemaOf<MobileUserRow>({
  id: 'number',
  username: 'string',
  password_hash: 'string',
  display_name: 'string',
  created_at: 'number',
  disabled: 'number',
  failed_attempts: 'number',
  locked_until: 'number?',
  last_login_at: 'number?',
});

export function parseMobileUserRow(value: unknown): MobileUserRow {
  return parseRow<MobileUserRow>(value, 'mobile_users', MOBILE_USER_SCHEMA);
}

export type MobileRefreshTokenRow = MobileRefreshTokensRow;

const MOBILE_REFRESH_TOKEN_SCHEMA = schemaOf<MobileRefreshTokenRow>({
  id: 'number',
  user_id: 'number',
  token_hash: 'string',
  device: 'string?',
  created_at: 'number',
  expires_at: 'number',
  revoked_at: 'number?',
  replaced_by: 'number?',
});

export function parseMobileRefreshTokenRow(value: unknown): MobileRefreshTokenRow {
  return parseRow<MobileRefreshTokenRow>(value, 'mobile_refresh_tokens', MOBILE_REFRESH_TOKEN_SCHEMA);
}

export type MobileCompletionRow = Pick<MobileLessonCompletionRow, 'lesson_id'>;

const MOBILE_COMPLETION_SCHEMA = schemaOf<MobileCompletionRow>({ lesson_id: 'string' });

export function parseMobileCompletionRow(value: unknown): MobileCompletionRow {
  return parseRow<MobileCompletionRow>(value, 'mobile_lesson_completion', MOBILE_COMPLETION_SCHEMA);
}

export type MobileScoreRow = Pick<MobileLessonScoresRow, 'lesson_id' | 'correct' | 'total' | 'updated_at'>;

const MOBILE_SCORE_SCHEMA = schemaOf<MobileScoreRow>({
  lesson_id: 'string',
  correct: 'number',
  total: 'number',
  updated_at: 'number',
});

export function parseMobileScoreRow(value: unknown): MobileScoreRow {
  return parseRow<MobileScoreRow>(value, 'mobile_lesson_scores', MOBILE_SCORE_SCHEMA);
}

export type MobileCardRow = Pick<MobileCardsRow, 'kind' | 'item_id' | 'box' | 'due_at'>;

const MOBILE_CARD_SCHEMA = schemaOf<MobileCardRow>({
  kind: 'string',
  item_id: 'string',
  box: 'number',
  due_at: 'number',
});

export function parseMobileCardRow(value: unknown): MobileCardRow {
  const row = parseRow<MobileCardRow>(value, 'mobile_cards', MOBILE_CARD_SCHEMA);
  const validBox = row.box === 1 || row.box === 2 || row.box === 3 || row.box === 4 || row.box === 5;
  if (!validBox) {
    throw new RowParseError(
      { context: 'mobile_cards', field: 'box', actual: String(row.box), expected: '1 | 2 | 3 | 4 | 5' },
      `mobile_cards: 复习盒编号越界 ${row.box}`,
    );
  }
  return row;
}

export type MobileCardBoxRow = Pick<MobileCardsRow, 'box'>;

const MOBILE_CARD_BOX_SCHEMA = schemaOf<MobileCardBoxRow>({ box: 'number' });

export function parseMobileCardBoxRow(value: unknown): MobileCardBoxRow {
  return parseRow<MobileCardBoxRow>(value, 'mobile_cards', MOBILE_CARD_BOX_SCHEMA);
}
