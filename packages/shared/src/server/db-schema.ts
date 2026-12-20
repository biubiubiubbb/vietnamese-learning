// 本文件由 scripts/gen-db-types.mjs 自动生成，请勿手改。
// 生成命令：node scripts/gen-db-types.mjs
// schema 来源：apps/api/src/db.ts 与 apps/mobile-api/src/db.ts 的建表 SQL（临时 SQLite 库的 sqlite_master + pragma table_info）。
// 覆盖 api 与 mobile-api 共用的全部表（含 mobile_*）。

/** 表 `admin_sessions` 的行类型（snake_case 列名与类型一一对应）。 */
export interface AdminSessionsRow {
  token: string;
  created_at: number;
  expires_at: number;
}

/** 表 `admin_users` 的行类型（snake_case 列名与类型一一对应）。 */
export interface AdminUsersRow {
  id: number;
  username: string;
  password_hash: string;
  created_at: number;
}

/** 表 `audio_assets` 的行类型（snake_case 列名与类型一一对应）。 */
export interface AudioAssetsRow {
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

/** 表 `config` 的行类型（snake_case 列名与类型一一对应）。 */
export interface ConfigRow {
  key: string;
  value: string;
}

/** 表 `lessons` 的行类型（snake_case 列名与类型一一对应）。 */
export interface LessonsRow {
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

/** 表 `mobile_cards` 的行类型（snake_case 列名与类型一一对应）。 */
export interface MobileCardsRow {
  user_id: number;
  kind: string;
  item_id: string;
  box: number;
  due_at: number;
  graded_at: number;
}

/** 表 `mobile_lesson_completion` 的行类型（snake_case 列名与类型一一对应）。 */
export interface MobileLessonCompletionRow {
  user_id: number;
  lesson_id: string;
  completed_at: number;
}

/** 表 `mobile_lesson_scores` 的行类型（snake_case 列名与类型一一对应）。 */
export interface MobileLessonScoresRow {
  user_id: number;
  lesson_id: string;
  correct: number;
  total: number;
  updated_at: number;
}

/** 表 `mobile_refresh_tokens` 的行类型（snake_case 列名与类型一一对应）。 */
export interface MobileRefreshTokensRow {
  id: number;
  user_id: number;
  token_hash: string;
  device: string | null;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
  replaced_by: number | null;
}

/** 表 `mobile_users` 的行类型（snake_case 列名与类型一一对应）。 */
export interface MobileUsersRow {
  id: number;
  username: string;
  password_hash: string;
  display_name: string;
  created_at: number;
  disabled: number;
  failed_attempts: number;
  locked_until: number | null;
  last_login_at: number | null;
}

/** 表 `pronunciation` 的行类型（snake_case 列名与类型一一对应）。 */
export interface PronunciationRow {
  key: string;
  payload: string;
}

/** 表 `sentences` 的行类型（snake_case 列名与类型一一对应）。 */
export interface SentencesRow {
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

/** 表 `translate_cache` 的行类型（snake_case 列名与类型一一对应）。 */
export interface TranslateCacheRow {
  source_lang: string;
  target_lang: string;
  source_text: string;
  translated: string;
  provider: string;
  updated_at: number;
}

/** 表 `units` 的行类型（snake_case 列名与类型一一对应）。 */
export interface UnitsRow {
  id: string;
  level: string;
  sort_order: number;
  title: string;
  subtitle: string;
  deleted_at: number | null;
}

/** 表 `user_cards` 的行类型（snake_case 列名与类型一一对应）。 */
export interface UserCardsRow {
  user_id: number;
  kind: string;
  item_id: string;
  box: number;
  due: number;
}

/** 表 `user_lesson_completions` 的行类型（snake_case 列名与类型一一对应）。 */
export interface UserLessonCompletionsRow {
  user_id: number;
  lesson_id: string;
  completed_at: number;
}

/** 表 `user_scores` 的行类型（snake_case 列名与类型一一对应）。 */
export interface UserScoresRow {
  user_id: number;
  lesson_id: string;
  correct: number;
  total: number;
  at: number;
}

/** 表 `user_sessions` 的行类型（snake_case 列名与类型一一对应）。 */
export interface UserSessionsRow {
  token: string;
  user_id: number;
  created_at: number;
  expires_at: number;
}

/** 表 `users` 的行类型（snake_case 列名与类型一一对应）。 */
export interface UsersRow {
  id: number;
  username: string;
  password_hash: string;
  status: string;
  created_at: number;
  last_login_at: number | null;
  last_study_at: number | null;
  failed_attempts: number;
  locked_until: number | null;
}

/** 表 `vocab` 的行类型（snake_case 列名与类型一一对应）。 */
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

/** 表名 → 行类型的映射。 */
export interface DbTableRows {
  admin_sessions: AdminSessionsRow;
  admin_users: AdminUsersRow;
  audio_assets: AudioAssetsRow;
  config: ConfigRow;
  lessons: LessonsRow;
  mobile_cards: MobileCardsRow;
  mobile_lesson_completion: MobileLessonCompletionRow;
  mobile_lesson_scores: MobileLessonScoresRow;
  mobile_refresh_tokens: MobileRefreshTokensRow;
  mobile_users: MobileUsersRow;
  pronunciation: PronunciationRow;
  sentences: SentencesRow;
  translate_cache: TranslateCacheRow;
  units: UnitsRow;
  user_cards: UserCardsRow;
  user_lesson_completions: UserLessonCompletionsRow;
  user_scores: UserScoresRow;
  user_sessions: UserSessionsRow;
  users: UsersRow;
  vocab: VocabRow;
}

export type DbTableName = keyof DbTableRows;
