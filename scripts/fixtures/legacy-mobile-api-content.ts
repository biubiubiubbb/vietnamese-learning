// 这是一份历史快照夹具：改造前（提交 7cc859b）的 apps/mobile-api/src/modules/content.ts。
// 它故意保留了本地重抄契约 DTO、`type Row = any` 等写法，用来证明结构规则能抓住这类代码。
// 固定成文件而不是从仓库历史里取：CI 是浅克隆（fetch-depth 1），历史对象不存在；这样任何 clone 深度下都成立。
// 注意：这是夹具，不是源码，不要把它当成待修代码。
import express from 'express';
import type { Request, Response } from 'express';
import { db, jsonParse } from '../db.js';

type Row = any;

/*
 * 以下 DTO 形状与 packages/mobile-contracts/src/types.ts 对齐（字段命名 camelCase）。
 * NodeNext 无法解析该包 exports 指向的 .ts 源文件，这里按同款形状本地声明。
 */

export interface VocabDto {
  id: string;
  vi: string;
  zh: string;
  pos: string;
  hanViet?: string;
  example?: { vi: string; zh: string };
  note?: string;
  tags: string[];
}

export interface SentenceDto {
  id: string;
  lessonId: string;
  order: number;
  vi: string;
  zh: string;
  tag: string;
}

export interface LessonSummaryDto {
  id: string;
  unitId: string;
  order: number;
  title: string;
  goals: string[];
  estimatedMinutes: number;
}

export interface UnitDto {
  id: string;
  level: string;
  order: number;
  title: string;
  subtitle: string;
  lessons: LessonSummaryDto[];
}

const PRONUNCIATION_KEYS = [
  'alphabet',
  'tones',
  'consonantGroups',
  'vowelGroups',
  'minimalPairs',
  'toneRules',
];

export interface PronunciationPayload {
  alphabet: unknown[];
  tones: unknown[];
  consonantGroups: unknown[];
  vowelGroups: unknown[];
  minimalPairs: unknown[];
  toneRules: unknown[];
}

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

function getPronunciation(): PronunciationPayload {
  const rows = db.prepare('SELECT key, payload FROM pronunciation').all() as Row[];
  const map: Record<string, unknown[]> = Object.fromEntries(
    rows.map((row) => [row.key, jsonParse(row.payload, [])]),
  );
  const out = {} as PronunciationPayload;
  for (const key of PRONUNCIATION_KEYS) {
    out[key as keyof PronunciationPayload] = map[key] ?? [];
  }
  return out;
}

function mapLessonSummary(row: Row): LessonSummaryDto {
  const goals = jsonParse<string[]>(row.goals, []);
  const vocabIds = jsonParse<string[]>(row.vocab_ids, []);
  const grammar = jsonParse<any[]>(row.grammar, []);
  const dialogues = jsonParse<any[]>(row.dialogues, []);
  const exercises = jsonParse<any[]>(row.exercises, []);
  return {
    id: row.id,
    unitId: row.unit_id,
    order: row.sort_order,
    title: row.title,
    goals,
    estimatedMinutes: Math.max(
      5,
      goals.length * 2 + vocabIds.length * 1 + grammar.length * 4 + dialogues.length * 6 + exercises.length * 2,
    ),
  };
}

function mapUnit(row: Row, lessonRows: Row[]): UnitDto {
  return {
    id: row.id,
    level: row.level,
    order: row.sort_order,
    title: row.title,
    subtitle: row.subtitle,
    lessons: lessonRows
      .filter((lesson) => lesson.unit_id === row.id)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(mapLessonSummary),
  };
}

function mapVocab(row: Row): VocabDto {
  return {
    id: row.id,
    vi: row.vi,
    zh: row.zh,
    pos: row.pos,
    ...(row.han_viet ? { hanViet: row.han_viet } : {}),
    ...(row.example_vi ? { example: { vi: row.example_vi, zh: row.example_zh ?? '' } } : {}),
    ...(row.note ? { note: row.note } : {}),
    tags: jsonParse<string[]>(row.tags, []),
  };
}

function mapSentence(row: Row): SentenceDto {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    order: row.sort_order,
    vi: row.vi,
    zh: row.zh,
    tag: row.tag,
  };
}

function mapSentenceDetail(row: Row) {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    order: row.sort_order,
    vi: row.vi,
    zh: row.zh,
    tag: row.tag,
    chunks: jsonParse<unknown[]>(row.chunks, []),
    ...(row.note ? { note: row.note } : {}),
  };
}

export function createContentRouter(): express.Router {
  const router = express.Router();

  router.get('/content', (_req: Request, res: Response) => {
    const units = db
      .prepare('SELECT * FROM units WHERE deleted_at IS NULL ORDER BY level, sort_order')
      .all() as Row[];
    const lessons = db
      .prepare('SELECT * FROM lessons WHERE deleted_at IS NULL ORDER BY unit_id, sort_order')
      .all() as Row[];
    const vocab = db
      .prepare('SELECT * FROM vocab WHERE deleted_at IS NULL ORDER BY id')
      .all() as Row[];
    const sentences = db
      .prepare('SELECT * FROM sentences WHERE deleted_at IS NULL ORDER BY lesson_id, sort_order')
      .all() as Row[];
    res.json({
      units: units.map((row) => mapUnit(row, lessons)),
      vocab: vocab.map(mapVocab),
      sentences: sentences.map(mapSentence),
      pronunciation: getPronunciation(),
    });
  });

  router.get('/content/units/:unitId', (req: Request, res: Response) => {
    const row = db
      .prepare('SELECT * FROM units WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.unitId) as Row | undefined;
    if (!row) return fail(res, 404, 'not_found', '单元不存在');
    const lessons = db
      .prepare('SELECT * FROM lessons WHERE unit_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(req.params.unitId) as Row[];
    res.json(mapUnit(row, lessons));
  });

  router.get('/content/lessons/:id', (req: Request, res: Response) => {
    const row = db
      .prepare('SELECT * FROM lessons WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as Row | undefined;
    if (!row) return fail(res, 404, 'not_found', '课程不存在');
    const sentences = db
      .prepare('SELECT * FROM sentences WHERE lesson_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(req.params.id) as Row[];
    res.json({
      id: row.id,
      unitId: row.unit_id,
      order: row.sort_order,
      title: row.title,
      goals: jsonParse<string[]>(row.goals, []),
      vocabIds: jsonParse<string[]>(row.vocab_ids, []),
      grammar: jsonParse<unknown[]>(row.grammar, []),
      dialogues: jsonParse<unknown[]>(row.dialogues, []),
      exercises: jsonParse<unknown[]>(row.exercises, []),
      sentences: sentences.map(mapSentenceDetail),
    });
  });

  router.get('/vocabulary', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const tags = (typeof req.query.tags === 'string' ? req.query.tags : '')
      .split(',')
      .map((tag: string) => tag.trim())
      .filter(Boolean);
    let sql = 'SELECT * FROM vocab WHERE deleted_at IS NULL';
    const params: unknown[] = [];
    if (q) {
      sql += " AND (vi LIKE ? OR zh LIKE ? OR COALESCE(note, '') LIKE ?)";
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    sql += ' ORDER BY id';
    let rows = db.prepare(sql).all(...params) as Row[];
    if (tags.length > 0) {
      rows = rows.filter((row) => {
        const rowTags = jsonParse<string[]>(row.tags, []);
        return tags.every((tag) => rowTags.includes(tag));
      });
    }
    res.json(rows.map(mapVocab));
  });

  return router;
}