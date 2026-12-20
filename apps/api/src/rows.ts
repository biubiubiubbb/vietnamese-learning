import type {
  ChunkRole,
  Dialogue,
  Exercise,
  GrammarPoint,
  Level,
  Pos,
  SentenceTag,
  VocabTag,
} from '@viet/shared/types';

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

export function countOf(value: unknown, context: string): number {
  return parseRow<{ n: number }>(value, context, { n: 'number' }).n;
}

export const LEVELS: readonly Level[] = ['A1', 'A2'];
export const POS_VALUES: readonly Pos[] = [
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
];
export const VOCAB_TAGS: readonly VocabTag[] = [
  'core',
  'greeting',
  'people',
  'number',
  'time',
  'family',
  'shopping',
  'food',
  'travel',
  'work',
  'hobby',
  'grammar',
];
export const SENTENCE_TAGS: readonly SentenceTag[] = ['statement', 'question', 'negative', 'request', 'exclaim'];
export const CHUNK_ROLES: readonly ChunkRole[] = [
  'subject',
  'predicate',
  'object',
  'modifier',
  'time',
  'place',
  'particle',
];
export const USER_STATUSES = ['normal', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
export const CARD_KINDS = ['vocab', 'sentence'] as const;
export type CardKind = (typeof CARD_KINDS)[number];

/* ---------- 内容表 ---------- */

export interface UnitRow {
  id: string;
  level: string;
  sort_order: number;
  title: string;
  subtitle: string;
  deleted_at: number | null;
}

const UNIT_SCHEMA: Schema<UnitRow> = {
  id: 'string',
  level: 'string',
  sort_order: 'number',
  title: 'string',
  subtitle: 'string',
  deleted_at: 'number?',
};

export function parseUnitRow(value: unknown): UnitRow {
  const row = parseRow<UnitRow>(value, 'units', UNIT_SCHEMA);
  oneOf(row.level, LEVELS, 'units', 'level');
  return row;
}

export interface LessonRow {
  id: string;
  unit_id: string;
  sort_order: number;
  title: string;
  goals: string;
  vocab_ids: string;
  grammar: string;
  dialogues: string;
  exercises: string;
  deleted_at: number | null;
}

const LESSON_SCHEMA: Schema<LessonRow> = {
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
};

export function parseLessonRow(value: unknown): LessonRow {
  const row = parseRow<LessonRow>(value, 'lessons', LESSON_SCHEMA);
  parseStringArray(row.goals, 'lessons', 'goals');
  parseStringArray(row.vocab_ids, 'lessons', 'vocab_ids');
  parseJsonArray<unknown>(row.grammar, 'lessons', 'grammar');
  parseJsonArray<unknown>(row.dialogues, 'lessons', 'dialogues');
  parseJsonArray<unknown>(row.exercises, 'lessons', 'exercises');
  return row;
}

export interface VocabRow {
  id: string;
  vi: string;
  zh: string;
  pos: string;
  han_viet: string | null;
  example_vi: string | null;
  example_zh: string | null;
  note: string | null;
  tags: string;
  deleted_at: number | null;
}

const VOCAB_SCHEMA: Schema<VocabRow> = {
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
};

export function parseVocabRow(value: unknown): VocabRow {
  const row = parseRow<VocabRow>(value, 'vocab', VOCAB_SCHEMA);
  oneOf(row.pos, POS_VALUES, 'vocab', 'pos');
  for (const tag of parseStringArray(row.tags, 'vocab', 'tags')) {
    oneOf(tag, VOCAB_TAGS, 'vocab', 'tags');
  }
  return row;
}

export interface SentenceRow {
  id: string;
  lesson_id: string;
  sort_order: number;
  vi: string;
  zh: string;
  tag: string;
  chunks: string;
  note: string | null;
  exercises: string;
  deleted_at: number | null;
}

const SENTENCE_SCHEMA: Schema<SentenceRow> = {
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
};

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

export interface PronunciationRow {
  key: string;
  payload: string;
}

export function parsePronunciationRow(value: unknown): PronunciationRow {
  const row = parseRow<PronunciationRow>(value, 'pronunciation', { key: 'string', payload: 'string' });
  parseJsonArray<unknown>(row.payload, 'pronunciation', 'payload');
  return row;
}

export interface ConfigRow {
  key: string;
  value: string;
}

export function parseConfigRow(value: unknown): ConfigRow {
  const row = parseRow<ConfigRow>(value, 'config', { key: 'string', value: 'string' });
  parseJson<unknown>(row.value, 'config', 'value');
  return row;
}

/* ---------- 音频表 ---------- */

export interface AudioAssetRow {
  id: number;
  text: string;
  voice: string;
  data: Uint8Array;
  mime: string;
  source: string;
  status: string;
  enabled: number;
  error: string | null;
  updated_at: number;
}

const AUDIO_ASSET_SCHEMA: Schema<AudioAssetRow> = {
  id: 'number',
  text: 'string',
  voice: 'string',
  data: 'bytes',
  mime: 'string',
  source: 'string',
  status: 'string',
  enabled: 'number',
  error: 'string?',
  updated_at: 'number',
};

export function parseAudioAssetRow(value: unknown): AudioAssetRow {
  return parseRow<AudioAssetRow>(value, 'audio_assets', AUDIO_ASSET_SCHEMA);
}

export interface AudioGroupRow {
  id: number;
  text: string;
  voice: string;
  mime: string;
  source: string;
  status: string;
  enabled: number;
  error: string | null;
  updated_at: number;
  bytes: number;
}

const AUDIO_GROUP_SCHEMA: Schema<AudioGroupRow> = {
  id: 'number',
  text: 'string',
  voice: 'string',
  mime: 'string',
  source: 'string',
  status: 'string',
  enabled: 'number',
  error: 'string?',
  updated_at: 'number',
  bytes: 'number',
};

export function parseAudioGroupRow(value: unknown): AudioGroupRow {
  return parseRow<AudioGroupRow>(value, 'audio_assets', AUDIO_GROUP_SCHEMA);
}

export interface AudioIndexRow {
  id: number;
  text: string;
  voice: string;
}

export function parseAudioIndexRow(value: unknown): AudioIndexRow {
  return parseRow<AudioIndexRow>(value, 'audio_assets', { id: 'number', text: 'string', voice: 'string' });
}

export interface AudioHealthRow {
  status: string;
  enabled: number;
  n: number;
}

export function parseAudioHealthRow(value: unknown): AudioHealthRow {
  return parseRow<AudioHealthRow>(value, 'audio_assets', { status: 'string', enabled: 'number', n: 'number' });
}

export interface AudioStatusRow {
  status: string;
}

export function parseAudioStatusRow(value: unknown): AudioStatusRow {
  return parseRow<AudioStatusRow>(value, 'audio_assets', { status: 'string' });
}

export interface AudioIdRow {
  id: number;
}

export function parseAudioIdRow(value: unknown): AudioIdRow {
  return parseRow<AudioIdRow>(value, 'audio_assets', { id: 'number' });
}

/* ---------- 管理员表 ---------- */

export interface AdminUserRow {
  username: string;
  password_hash: string;
}

export function parseAdminUserRow(value: unknown): AdminUserRow {
  return parseRow<AdminUserRow>(value, 'admin_users', { username: 'string', password_hash: 'string' });
}

export interface AdminSessionRow {
  token: string;
  expires_at: number;
}

export function parseAdminSessionRow(value: unknown): AdminSessionRow {
  return parseRow<AdminSessionRow>(value, 'admin_sessions', { token: 'string', expires_at: 'number' });
}

/* ---------- 客户账号与进度表 ---------- */

export interface PublicUserRow {
  id: number;
  username: string;
  status: UserStatus;
  created_at: number;
  last_login_at: number | null;
  last_study_at: number | null;
}

interface PublicUserRaw {
  id: number;
  username: string;
  status: string;
  created_at: number;
  last_login_at: number | null;
  last_study_at: number | null;
}

const PUBLIC_USER_SCHEMA: Schema<PublicUserRaw> = {
  id: 'number',
  username: 'string',
  status: 'string',
  created_at: 'number',
  last_login_at: 'number?',
  last_study_at: 'number?',
};

export function parsePublicUserRow(value: unknown): PublicUserRow {
  const row = parseRow<PublicUserRaw>(value, 'users', PUBLIC_USER_SCHEMA);
  return { ...row, status: oneOf(row.status, USER_STATUSES, 'users.status') };
}

export interface UserRow extends PublicUserRow {
  password_hash: string;
  failed_attempts: number;
  locked_until: number | null;
}

interface UserRaw extends PublicUserRaw {
  password_hash: string;
  failed_attempts: number;
  locked_until: number | null;
}

const USER_SCHEMA: Schema<UserRaw> = {
  ...PUBLIC_USER_SCHEMA,
  password_hash: 'string',
  failed_attempts: 'number',
  locked_until: 'number?',
};

export function parseUserRow(value: unknown): UserRow {
  const row = parseRow<UserRaw>(value, 'users', USER_SCHEMA);
  return { ...row, status: oneOf(row.status, USER_STATUSES, 'users.status') };
}

export interface UserSessionRow {
  user_id: number;
  expires_at: number;
}

export function parseUserSessionRow(value: unknown): UserSessionRow {
  return parseRow<UserSessionRow>(value, 'user_sessions', { user_id: 'number', expires_at: 'number' });
}

export interface CompletionRow {
  lesson_id: string;
}

export function parseCompletionRow(value: unknown): CompletionRow {
  return parseRow<CompletionRow>(value, 'user_lesson_completions', { lesson_id: 'string' });
}

export interface CompletionWithTimeRow {
  lesson_id: string;
  completed_at: number;
}

export function parseCompletionWithTimeRow(value: unknown): CompletionWithTimeRow {
  return parseRow<CompletionWithTimeRow>(value, 'user_lesson_completions', {
    lesson_id: 'string',
    completed_at: 'number',
  });
}

export interface ScoreRow {
  lesson_id: string;
  correct: number;
  total: number;
  at: number;
}

export function parseScoreRow(value: unknown): ScoreRow {
  return parseRow<ScoreRow>(value, 'user_scores', {
    lesson_id: 'string',
    correct: 'number',
    total: 'number',
    at: 'number',
  });
}

export interface CardRow {
  kind: CardKind;
  item_id: string;
  box: number;
  due: number;
}

interface CardRaw {
  kind: string;
  item_id: string;
  box: number;
  due: number;
}

const CARD_SCHEMA: Schema<CardRaw> = { kind: 'string', item_id: 'string', box: 'number', due: 'number' };

export function parseCardRow(value: unknown): CardRow {
  const row = parseRow<CardRaw>(value, 'user_cards', CARD_SCHEMA);
  return { ...row, kind: oneOf(row.kind, CARD_KINDS, 'user_cards.kind') };
}

export interface CardSummaryRow {
  kind: CardKind;
  box: number;
  due: number;
}

export function parseCardSummaryRow(value: unknown): CardSummaryRow {
  const row = parseRow<Omit<CardSummaryRow, 'kind'> & { kind: string }>(value, 'user_cards', {
    kind: 'string',
    box: 'number',
    due: 'number',
  });
  return { ...row, kind: oneOf(row.kind, CARD_KINDS, 'user_cards.kind') };
}

export interface CardBoxRow {
  box: number;
}

export function parseCardBoxRow(value: unknown): CardBoxRow {
  return parseRow<CardBoxRow>(value, 'user_cards', { box: 'number' });
}

export interface LessonMetaRow {
  id: string;
  title: string;
  unit_id: string;
  sort_order: number;
  unit_title: string | null;
  level: string | null;
  unit_sort: number | null;
}

export function parseLessonMetaRow(value: unknown): LessonMetaRow {
  return parseRow<LessonMetaRow>(value, 'lessons', {
    id: 'string',
    title: 'string',
    unit_id: 'string',
    sort_order: 'number',
    unit_title: 'string?',
    level: 'string?',
    unit_sort: 'number?',
  });
}

export interface UnitLessonCountRow {
  id: string;
  title: string;
  level: string;
  sort_order: number;
  total: number;
}

export function parseUnitLessonCountRow(value: unknown): UnitLessonCountRow {
  return parseRow<UnitLessonCountRow>(value, 'units', {
    id: 'string',
    title: 'string',
    level: 'string',
    sort_order: 'number',
    total: 'number',
  });
}

export interface LessonRefRow {
  unit_id: string;
  vocab_ids: string;
}

export function parseLessonRefRow(value: unknown): LessonRefRow {
  return parseRow<LessonRefRow>(value, 'lessons', { unit_id: 'string', vocab_ids: 'string' });
}

export interface SentenceLessonRow {
  lesson_id: string;
}

export function parseSentenceLessonRow(value: unknown): SentenceLessonRow {
  return parseRow<SentenceLessonRow>(value, 'sentences', { lesson_id: 'string' });
}

export interface VocabRefLessonRow {
  id: string;
  title: string;
  vocab_ids: string;
  deleted_at: number | null;
}

export function parseVocabRefLessonRow(value: unknown): VocabRefLessonRow {
  return parseRow<VocabRefLessonRow>(value, 'lessons', {
    id: 'string',
    title: 'string',
    vocab_ids: 'string',
    deleted_at: 'number?',
  });
}

export interface VocabRefSentenceRow {
  id: string;
  vi: string;
  chunks: string;
  deleted_at: number | null;
}

export function parseVocabRefSentenceRow(value: unknown): VocabRefSentenceRow {
  return parseRow<VocabRefSentenceRow>(value, 'sentences', {
    id: 'string',
    vi: 'string',
    chunks: 'string',
    deleted_at: 'number?',
  });
}

/* ---------- 翻译词库与缓存 ---------- */

export interface DictRow {
  vi: string;
  zh: string;
}

export function parseDictRow(value: unknown): DictRow {
  return parseRow<DictRow>(value, 'dictionary', { vi: 'string', zh: 'string' });
}

export interface TranslateCacheRow {
  translated: string;
}

export function parseTranslateCacheRow(value: unknown): TranslateCacheRow {
  return parseRow<TranslateCacheRow>(value, 'translate_cache', { translated: 'string' });
}

/* ---------- 内容 JSON 字段 ---------- */

export function parseLessonGrammar(row: LessonRow): GrammarPoint[] {
  return parseJsonArray<GrammarPoint>(row.grammar, `lessons(${row.id}).grammar`);
}

export function parseLessonDialogues(row: LessonRow): Dialogue[] {
  return parseJsonArray<Dialogue>(row.dialogues, `lessons(${row.id}).dialogues`);
}

export function parseLessonExercises(row: LessonRow): Exercise[] {
  return parseJsonArray<Exercise>(row.exercises, `lessons(${row.id}).exercises`);
}
