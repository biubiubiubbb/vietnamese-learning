import express from 'express';
import type { Request, Response } from 'express';
import type {
  ChunkRole,
  ContentBundleDto,
  ContentLevel,
  Dialogue,
  Exercise,
  GrammarPoint,
  LessonDetailDto,
  LessonSummaryDto,
  PartOfSpeech,
  PronunciationPayload,
  SentenceChunkDto,
  SentenceDetailDto,
  SentenceDto,
  UnitDto,
  VocabDto,
} from '@viet/mobile-contracts/types';
import { db } from '../db.js';
import {
  oneOf,
  parseJsonArray,
  parseLessonRow,
  parsePronunciationRow,
  parseSentenceRow,
  parseStringArray,
  parseUnitRow,
  parseVocabRow,
  parseRow,
  type LessonRow,
} from '../rows.js';

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

const CONTENT_LEVELS: readonly ContentLevel[] = ['A1', 'A2'];

const PARTS_OF_SPEECH: readonly PartOfSpeech[] = [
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

type SentenceTagDto = SentenceDto['tag'];
const SENTENCE_TAGS: readonly SentenceTagDto[] = ['statement', 'question', 'negative', 'request', 'exclaim'];

const CHUNK_ROLES: readonly ChunkRole[] = [
  'subject',
  'predicate',
  'object',
  'modifier',
  'time',
  'place',
  'particle',
];

interface ChunkInput {
  vi: string;
  zh: string;
  role: string;
  vocabId: string | null;
}

const CHUNK_SCHEMA = {
  vi: 'string',
  zh: 'string',
  role: 'string',
  vocabId: 'string?',
} as const satisfies { [K in keyof ChunkInput]: 'string' | 'string?' };

function parseChunks(value: unknown, context: string): SentenceChunkDto[] {
  return parseJsonArray<unknown>(value, context).map((item, index) => {
    const row = parseRow<ChunkInput>(item, `${context}[${index}]`, CHUNK_SCHEMA);
    const chunk: SentenceChunkDto = {
      vi: row.vi,
      zh: row.zh,
      role: oneOf(row.role, CHUNK_ROLES, `${context}[${index}].role`),
    };
    if (row.vocabId) chunk.vocabId = row.vocabId;
    return chunk;
  });
}

function getPronunciation(): PronunciationPayload {
  const rows = db.prepare('SELECT key, payload FROM pronunciation').all().map(parsePronunciationRow);
  const raw = new Map(rows.map((row) => [row.key, row.payload]));
  const parse = <K extends keyof PronunciationPayload>(key: K): PronunciationPayload[K] =>
    parseJsonArray<PronunciationPayload[K][number]>(raw.get(key), `pronunciation.${key}`) as PronunciationPayload[K];
  return {
    alphabet: parse('alphabet'),
    tones: parse('tones'),
    consonantGroups: parse('consonantGroups'),
    vowelGroups: parse('vowelGroups'),
    minimalPairs: parse('minimalPairs'),
    toneRules: parse('toneRules'),
  };
}

function mapLessonSummary(row: LessonRow): LessonSummaryDto {
  const context = `lessons(${row.id})`;
  const goals = parseStringArray(row.goals, `${context}.goals`);
  const vocabIds = parseStringArray(row.vocab_ids, `${context}.vocab_ids`);
  const grammar = parseJsonArray<GrammarPoint>(row.grammar, `${context}.grammar`);
  const dialogues = parseJsonArray<Dialogue>(row.dialogues, `${context}.dialogues`);
  const exercises = parseJsonArray<Exercise>(row.exercises, `${context}.exercises`);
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

function mapUnit(value: unknown, lessonRows: LessonRow[]): UnitDto {
  const row = parseUnitRow(value);
  return {
    id: row.id,
    level: oneOf(row.level, CONTENT_LEVELS, `units(${row.id}).level`),
    order: row.sort_order,
    title: row.title,
    subtitle: row.subtitle,
    lessons: lessonRows
      .filter((lesson) => lesson.unit_id === row.id)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(mapLessonSummary),
  };
}

function mapVocab(value: unknown): VocabDto {
  const row = parseVocabRow(value);
  return {
    id: row.id,
    vi: row.vi,
    zh: row.zh,
    pos: oneOf(row.pos, PARTS_OF_SPEECH, `vocab(${row.id}).pos`),
    ...(row.han_viet ? { hanViet: row.han_viet } : {}),
    ...(row.example_vi ? { example: { vi: row.example_vi, zh: row.example_zh ?? '' } } : {}),
    ...(row.note ? { note: row.note } : {}),
    tags: parseStringArray(row.tags, `vocab(${row.id}).tags`) as VocabDto['tags'],
  };
}

function mapSentence(value: unknown): SentenceDto {
  const row = parseSentenceRow(value);
  return {
    id: row.id,
    lessonId: row.lesson_id,
    order: row.sort_order,
    vi: row.vi,
    zh: row.zh,
    tag: oneOf(row.tag, SENTENCE_TAGS, `sentences(${row.id}).tag`),
  };
}

function mapSentenceDetail(row: unknown): SentenceDetailDto {
  const sentence = parseSentenceRow(row);
  return {
    ...mapSentence(sentence),
    chunks: parseChunks(sentence.chunks, `sentences(${sentence.id}).chunks`),
    ...(sentence.note ? { note: sentence.note } : {}),
  };
}

export function createContentRouter(): express.Router {
  const router = express.Router();

  router.get('/content', (_req: Request, res: Response) => {
    const units = db
      .prepare('SELECT * FROM units WHERE deleted_at IS NULL ORDER BY level, sort_order')
      .all();
    const lessons = db
      .prepare('SELECT * FROM lessons WHERE deleted_at IS NULL ORDER BY unit_id, sort_order')
      .all()
      .map(parseLessonRow);
    const vocab = db
      .prepare('SELECT * FROM vocab WHERE deleted_at IS NULL ORDER BY id')
      .all();
    const sentences = db
      .prepare('SELECT * FROM sentences WHERE deleted_at IS NULL ORDER BY lesson_id, sort_order')
      .all();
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
      .get(req.params.unitId);
    if (!row) return fail(res, 404, 'not_found', '单元不存在');
    const lessons = db
      .prepare('SELECT * FROM lessons WHERE unit_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(req.params.unitId)
      .map(parseLessonRow);
    const unit: UnitDto = mapUnit(row, lessons);
    res.json(unit);
  });

  router.get('/content/lessons/:id', (req: Request, res: Response) => {
    const row = db
      .prepare('SELECT * FROM lessons WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id);
    if (!row) return fail(res, 404, 'not_found', '课程不存在');
    const lesson = parseLessonRow(row);
    const context = `lessons(${lesson.id})`;
    const sentences = db
      .prepare('SELECT * FROM sentences WHERE lesson_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(req.params.id);
    const detail: LessonDetailDto = {
      id: lesson.id,
      unitId: lesson.unit_id,
      order: lesson.sort_order,
      title: lesson.title,
      goals: parseStringArray(lesson.goals, `${context}.goals`),
      vocabIds: parseStringArray(lesson.vocab_ids, `${context}.vocab_ids`),
      grammar: parseJsonArray<GrammarPoint>(lesson.grammar, `${context}.grammar`),
      dialogues: parseJsonArray<Dialogue>(lesson.dialogues, `${context}.dialogues`),
      exercises: parseJsonArray<Exercise>(lesson.exercises, `${context}.exercises`),
      sentences: sentences.map(mapSentenceDetail),
    };
    res.json(detail);
  });

  router.get('/vocabulary', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const tags = (typeof req.query.tags === 'string' ? req.query.tags : '')
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
    let sql = 'SELECT * FROM vocab WHERE deleted_at IS NULL';
    const params: unknown[] = [];
    if (q) {
      sql += " AND (vi LIKE ? OR zh LIKE ? OR COALESCE(note, '') LIKE ?)";
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    sql += ' ORDER BY id';
    let rows = db.prepare(sql).all(...params).map(parseVocabRow);
    if (tags.length > 0) {
      rows = rows.filter((row) => {
        const rowTags = parseStringArray(row.tags, `vocab(${row.id}).tags`);
        return tags.every((tag) => rowTags.includes(tag));
      });
    }
    const list: VocabDto[] = rows.map(mapVocab);
    res.json(list);
  });

  return router;
}
