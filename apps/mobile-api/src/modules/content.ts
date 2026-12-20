import express from 'express';
import type { Request, Response } from 'express';
import type {
  ContentBundleDto,
  Dialogue,
  Exercise,
  GrammarPoint,
  LessonDetailDto,
  LessonSummaryDto,
  PronunciationPayload,
  SentenceChunkDto,
  SentenceDetailDto,
  SentenceDto,
  UnitDto,
  VocabDto,
} from '@viet/mobile-contracts/types';
import { db, jsonParse } from '../db.js';

type Row = any;

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

const EMPTY_PRONUNCIATION: PronunciationPayload = {
  alphabet: [],
  tones: [],
  consonantGroups: [],
  vowelGroups: [],
  minimalPairs: [],
  toneRules: [],
};

function getPronunciation(): PronunciationPayload {
  const rows = db.prepare('SELECT key, payload FROM pronunciation').all() as Array<{ key: string; payload: string }>;
  const raw = new Map(rows.map((row) => [row.key, row.payload]));
  const parse = <K extends keyof PronunciationPayload>(key: K): PronunciationPayload[K] =>
    jsonParse(raw.get(key), EMPTY_PRONUNCIATION[key]);
  return {
    alphabet: parse('alphabet'),
    tones: parse('tones'),
    consonantGroups: parse('consonantGroups'),
    vowelGroups: parse('vowelGroups'),
    minimalPairs: parse('minimalPairs'),
    toneRules: parse('toneRules'),
  };
}

function mapLessonSummary(row: Row): LessonSummaryDto {
  const goals = jsonParse<string[]>(row.goals, []);
  const vocabIds = jsonParse<string[]>(row.vocab_ids, []);
  const grammar = jsonParse<GrammarPoint[]>(row.grammar, []);
  const dialogues = jsonParse<Dialogue[]>(row.dialogues, []);
  const exercises = jsonParse<Exercise[]>(row.exercises, []);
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

function mapSentenceDetail(row: Row): SentenceDetailDto {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    order: row.sort_order,
    vi: row.vi,
    zh: row.zh,
    tag: row.tag,
    chunks: jsonParse<SentenceChunkDto[]>(row.chunks, []),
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
    const payload: ContentBundleDto = {
      units: units.map((row) => mapUnit(row, lessons)),
      vocab: vocab.map(mapVocab),
      sentences: sentences.map(mapSentence),
      pronunciation: getPronunciation(),
    };
    res.json(payload);
  });

  router.get('/content/units/:unitId', (req: Request, res: Response) => {
    const row = db
      .prepare('SELECT * FROM units WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.unitId) as Row | undefined;
    if (!row) return fail(res, 404, 'not_found', '单元不存在');
    const lessons = db
      .prepare('SELECT * FROM lessons WHERE unit_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(req.params.unitId) as Row[];
    const unit: UnitDto = mapUnit(row, lessons);
    res.json(unit);
  });

  router.get('/content/lessons/:id', (req: Request, res: Response) => {
    const row = db
      .prepare('SELECT * FROM lessons WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as Row | undefined;
    if (!row) return fail(res, 404, 'not_found', '课程不存在');
    const sentences = db
      .prepare('SELECT * FROM sentences WHERE lesson_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(req.params.id) as Row[];
    const detail: LessonDetailDto = {
      id: row.id,
      unitId: row.unit_id,
      order: row.sort_order,
      title: row.title,
      goals: jsonParse<string[]>(row.goals, []),
      vocabIds: jsonParse<string[]>(row.vocab_ids, []),
      grammar: jsonParse<GrammarPoint[]>(row.grammar, []),
      dialogues: jsonParse<Dialogue[]>(row.dialogues, []),
      exercises: jsonParse<Exercise[]>(row.exercises, []),
      sentences: sentences.map(mapSentenceDetail),
    };
    res.json(detail);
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
    const list: VocabDto[] = rows.map(mapVocab);
    res.json(list);
  });

  return router;
}
