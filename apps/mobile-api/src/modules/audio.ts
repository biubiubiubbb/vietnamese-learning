import express from 'express';
import type { Request, Response } from 'express';
import { db } from '../db.js';
import { parseAudioBytesRow, parseAudioIndexRow } from '../rows.js';

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

/**
 * 音频复用现有 audio_assets 表（只读），不触发任何合成任务。
 * /audio/index 给出「文本 → 音色 → 播放地址」索引；/audio/:id 直接流式返回已生成的音频。
 */
export function createAudioRouter(): express.Router {
  const router = express.Router();

  router.get('/audio/index', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, text, voice FROM audio_assets
         WHERE enabled = 1 AND status = 'ready' AND length(data) > 0`,
      )
      .all()
      .map(parseAudioIndexRow);
    const index: Record<string, Record<string, string>> = {};
    for (const row of rows) {
      if (!index[row.text]) index[row.text] = {};
      index[row.text][row.voice] = `/api/v1/audio/${row.id}`;
    }
    res.json({ index });
  });

  router.get('/audio/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'invalid_id', '音频 ID 无效');
    const raw = db
      .prepare("SELECT data, mime FROM audio_assets WHERE id = ? AND enabled = 1 AND status = 'ready'")
      .get(id);
    if (!raw) return fail(res, 404, 'not_found', '音频不存在');
    const row = parseAudioBytesRow(raw);
    if (row.data.length === 0) return fail(res, 404, 'not_found', '音频不存在');
    res.setHeader('Content-Type', row.mime || 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(Buffer.from(row.data));
  });

  return router;
}
