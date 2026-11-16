import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../jwt.js';

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: number };
    }
  }
}

function unauthorized(res: Response) {
  res.status(401).json({ error: { code: 'unauthorized', message: '请先登录' } });
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  const userId = match ? verifyAccessToken(match[1]) : null;
  if (userId === null) {
    unauthorized(res);
    return;
  }
  req.auth = { userId };
  next();
}