import express from 'express';
import type { Request, Response } from 'express';
import type {
  GradeReviewCardResponse,
  LearningProgressDto,
  ReviewCardDto,
  ReviewGrade,
  ReviewKind,
} from '@viet/mobile-contracts/types';
import { leitnerDueAt, nextLeitnerBox } from '@viet/shared/leitner';
import { now } from '@viet/shared/server/db';
import { db } from '../db.js';
import {
  oneOf,
  parseCardBoxRow,
  parseCardRow,
  parseCompletionRow,
  parseScoreRow,
} from '../rows.js';

const KINDS: readonly ReviewKind[] = ['vocab', 'sentence'];
const GRADES: readonly ReviewGrade[] = ['again', 'good'];

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

function reviewBox(value: number, context: string): ReviewCardDto['box'] {
  if (value === 1 || value === 2 || value === 3 || value === 4 || value === 5) return value;
  throw new Error(`${context}: 复习盒编号越界 ${value}`);
}

/** 记录学习时间，让 web 端看到同一份最近学习时间。 */
function touchStudy(userId: number, at: number): void {
  db.prepare('UPDATE users SET last_study_at = ? WHERE id = ?').run(at, userId);
}

function lessonExists(lessonId: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 AS ok FROM lessons WHERE id = ? AND deleted_at IS NULL').get(lessonId),
  );
}

function itemExists(kind: ReviewKind, itemId: string): boolean {
  const table = kind === 'vocab' ? 'vocab' : 'sentences';
  return Boolean(
    db.prepare(`SELECT 1 AS ok FROM ${table} WHERE id = ? AND deleted_at IS NULL`).get(itemId),
  );
}

/** 移动端学习进度：与 web 共用 users / user_* 进度表，内容表仅做存在性校验。 */
export function createProgressRouter(): express.Router {
  const router = express.Router();

  router.get('/progress', (req: Request, res: Response) => {
    const userId = req.auth!.userId;
    const completed = db
      .prepare('SELECT lesson_id FROM user_lesson_completions WHERE user_id = ?')
      .all(userId)
      .map(parseCompletionRow);
    const scores = db
      .prepare('SELECT lesson_id, correct, total, at FROM user_scores WHERE user_id = ?')
      .all(userId)
      .map(parseScoreRow);
    const cards = db
      .prepare('SELECT kind, item_id, box, due FROM user_cards WHERE user_id = ?')
      .all(userId)
      .map(parseCardRow);

    const progress: LearningProgressDto = {
      completedLessonIds: completed.map((row) => row.lesson_id),
      scores: Object.fromEntries(
        scores.map((row) => [
          row.lesson_id,
          {
            correct: row.correct,
            total: row.total,
            submittedAt: new Date(row.at).toISOString(),
          },
        ]),
      ),
      reviewCards: cards.map((row) => ({
        kind: oneOf(row.kind, KINDS, `user_cards(${row.item_id}).kind`),
        itemId: row.item_id,
        box: reviewBox(row.box, `user_cards(${row.item_id}).box`),
        dueAt: new Date(row.due).toISOString(),
      })),
    };
    res.json(progress);
  });

  router.post('/progress/lessons/:id/complete', (req: Request, res: Response) => {
    const userId = req.auth!.userId;
    const lessonId = String(req.params.id);
    if (!lessonExists(lessonId)) return fail(res, 404, 'not_found', '课程不存在');
    const completedAt = now();
    db.prepare(
      `INSERT INTO user_lesson_completions (user_id, lesson_id, completed_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id, lesson_id) DO UPDATE SET completed_at = excluded.completed_at`,
    ).run(userId, lessonId, completedAt);
    touchStudy(userId, completedAt);
    res.json({ lessonId, completedAt: new Date(completedAt).toISOString() });
  });

  router.put('/progress/lessons/:id/score', (req: Request, res: Response) => {
    const userId = req.auth!.userId;
    const lessonId = String(req.params.id);
    const correct = Number(req.body?.correct);
    const total = Number(req.body?.total);
    if (!Number.isInteger(correct) || !Number.isInteger(total) || total < 1 || total > 100 || correct < 0 || correct > total) {
      return fail(res, 400, 'invalid_score', '成绩需为 0 ≤ 正确数 ≤ 总数 ≤ 100 的整数');
    }
    if (!lessonExists(lessonId)) return fail(res, 404, 'not_found', '课程不存在');
    const updatedAt = now();
    db.prepare(
      `INSERT INTO user_scores (user_id, lesson_id, correct, total, at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, lesson_id) DO UPDATE SET
         correct = excluded.correct, total = excluded.total, at = excluded.at`,
    ).run(userId, lessonId, correct, total, updatedAt);
    touchStudy(userId, updatedAt);
    res.json({ lessonId, correct, total, submittedAt: new Date(updatedAt).toISOString() });
  });

  router.post('/progress/cards/:kind/:itemId/grade', (req: Request, res: Response) => {
    const userId = req.auth!.userId;
    const rawKind = String(req.params.kind);
    const itemId = String(req.params.itemId);
    const rawGrade = String(req.body?.grade ?? '');
    if (!(KINDS as readonly string[]).includes(rawKind)) {
      return fail(res, 400, 'invalid_kind', '复习卡类型需为 vocab 或 sentence');
    }
    const kind = oneOf(rawKind, KINDS, 'kind');
    if (!(GRADES as readonly string[]).includes(rawGrade)) {
      return fail(res, 400, 'invalid_grade', '评分需为 again 或 good');
    }
    const grade = oneOf(rawGrade, GRADES, 'grade');
    if (!itemExists(kind, itemId)) return fail(res, 404, 'not_found', '复习条目不存在');

    const previousRaw = db
      .prepare('SELECT box FROM user_cards WHERE user_id = ? AND kind = ? AND item_id = ?')
      .get(userId, kind, itemId);
    const previous = previousRaw === undefined ? undefined : parseCardBoxRow(previousRaw);
    const box = nextLeitnerBox(previous?.box, grade);
    const gradedAt = now();
    const dueAt = leitnerDueAt(gradedAt, box);
    db.prepare(
      `INSERT INTO user_cards (user_id, kind, item_id, box, due) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, kind, item_id) DO UPDATE SET box = excluded.box, due = excluded.due`,
    ).run(userId, kind, itemId, box, dueAt);
    touchStudy(userId, gradedAt);

    const response: GradeReviewCardResponse = {
      card: {
        kind,
        itemId,
        box: reviewBox(box, `user_cards(${itemId}).box`),
        dueAt: new Date(dueAt).toISOString(),
      },
    };
    res.json(response);
  });

  router.delete('/progress', (req: Request, res: Response) => {
    const userId = req.auth!.userId;
    db.prepare('DELETE FROM user_lesson_completions WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM user_scores WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM user_cards WHERE user_id = ?').run(userId);
    res.json({ ok: true });
  });

  return router;
}
