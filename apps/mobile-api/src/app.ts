import cors from 'cors';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { CORS_ORIGINS } from './config.js';
import { requireAuth } from './middleware/bearer.js';
import { createAudioRouter } from './modules/audio.js';
import { createAuthRouter } from './modules/auth.js';
import { createContentRouter } from './modules/content.js';
import { createProgressRouter } from './modules/progress.js';

export function createApp(): express.Express {
  const app = express();
  app.use(cors({ origin: CORS_ORIGINS }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/v1/auth', createAuthRouter());
  app.use('/api/v1', requireAuth, createContentRouter());
  app.use('/api/v1', requireAuth, createProgressRouter());
  app.use('/api/v1', requireAuth, createAudioRouter());

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: { code: 'not_found', message: '接口不存在' } });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[mobile-api]', err);
    res.status(500).json({ error: { code: 'server_error', message: '服务器错误' } });
  });

  return app;
}