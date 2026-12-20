import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response } from 'express';
import type { AccountDto, AuthSessionDto } from '@viet/mobile-contracts/types';
import {
  LOGIN_LIMIT_PER_HOUR,
  RATE_LIMIT_WINDOW_MS,
  REFRESH_LIMIT_PER_HOUR,
  REGISTER_LIMIT_PER_HOUR,
} from '../config.js';
import { db, now } from '../db.js';
import { signAccessToken } from '../jwt.js';
import { requireAuth } from '../middleware/bearer.js';
import { createIpRateLimiter, type RateLimitDecision } from '../middleware/rateLimit.js';
import {
  parseMobileRefreshTokenRow,
  parseMobileUserRow,
  parseRow,
  requireRow,
  type MobileUserRow,
} from '../rows.js';

const REFRESH_DAYS = 30;
const LOCK_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

function rejectIfLimited(res: Response, decision: RateLimitDecision): boolean {
  if (!decision.limited) return false;
  res.setHeader('Retry-After', String(decision.retryAfter));
  fail(res, 429, 'rate_limited', '操作过于频繁，请稍后再试');
  return true;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = String(stored ?? '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = parts[1];
  const hash = parts[2];
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(candidate, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function accountOf(user: MobileUserRow): AccountDto {
  return {
    id: String(user.id),
    username: user.username,
    displayName: user.display_name,
    createdAt: new Date(user.created_at).toISOString(),
  };
}

function getDevice(req: Request): string {
  const deviceId = req.get('x-device-id');
  if (deviceId) return String(deviceId);
  const ua = req.get('user-agent') ?? '';
  return ua.slice(0, 200) || 'unknown';
}

function findUserById(userId: number): MobileUserRow {
  const raw = db.prepare('SELECT * FROM mobile_users WHERE id = ?').get(userId);
  return parseMobileUserRow(requireRow(raw, `mobile_users(${userId})`));
}

/** 签发一个会话：新 access token + 轮换的 refresh token（可选撤销旧 token_hash）。 */
function issueSession(req: Request, userId: number, oldTokenHash?: string): AuthSessionDto {
  const user = findUserById(userId);
  const accessToken = signAccessToken(userId);
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const createdAt = now();
  const expiresAt = createdAt + REFRESH_DAYS * 24 * 60 * 60 * 1000;
  if (oldTokenHash) {
    db.prepare('UPDATE mobile_refresh_tokens SET revoked_at = ? WHERE token_hash = ?').run(createdAt, oldTokenHash);
  }
  db.prepare(
    'INSERT INTO mobile_refresh_tokens (user_id, token_hash, device, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(userId, tokenHash, getDevice(req), createdAt, expiresAt);
  return {
    accessToken,
    refreshToken,
    account: accountOf(user),
  };
}

export function createAuthRouter(): express.Router {
  const router = express.Router();
  const limitOptions = { windowMs: RATE_LIMIT_WINDOW_MS };
  const registerLimiter = createIpRateLimiter({ limit: REGISTER_LIMIT_PER_HOUR, ...limitOptions });
  const loginLimiter = createIpRateLimiter({ limit: LOGIN_LIMIT_PER_HOUR, ...limitOptions });
  const refreshLimiter = createIpRateLimiter({ limit: REFRESH_LIMIT_PER_HOUR, ...limitOptions });

  router.post('/register', (req: Request, res: Response) => {
    if (rejectIfLimited(res, registerLimiter(req.ip ?? 'unknown'))) return;
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? '').trim() || username;
    if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
      return fail(res, 400, 'invalid_username', '用户名需为 3-32 位字母、数字或下划线');
    }
    if (password.length < 8 || password.length > 72) {
      return fail(res, 400, 'invalid_password', '密码长度需在 8-72 位之间');
    }
    let userId: number;
    try {
      const result = db.prepare(
        'INSERT INTO mobile_users (username, password_hash, display_name, created_at) VALUES (?, ?, ?, ?)',
      ).run(username, hashPassword(password), displayName, now());
      userId = Number(result.lastInsertRowid);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e ?? '');
      if (/UNIQUE/i.test(message)) return fail(res, 409, 'username_taken', '用户名已被使用');
      throw e;
    }
    res.status(201).json(issueSession(req, userId));
  });

  router.post('/login', (req: Request, res: Response) => {
    if (rejectIfLimited(res, loginLimiter(req.ip ?? 'unknown'))) return;
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const raw = db
      .prepare('SELECT * FROM mobile_users WHERE username = ? COLLATE NOCASE')
      .get(username);
    const user = raw === undefined ? undefined : parseMobileUserRow(raw);
    if (!user || user.disabled) {
      return fail(res, 401, 'invalid_credentials', '用户名或密码错误');
    }
    if (!verifyPassword(password, user.password_hash)) {
      if (user.locked_until && user.locked_until > now()) {
        const minutes = Math.max(1, Math.ceil((user.locked_until - now()) / 60000));
        return fail(res, 423, 'account_locked', `账号已锁定，请约 ${minutes} 分钟后再试`);
      }
      const attempts = user.failed_attempts + 1;
      if (attempts >= LOCK_ATTEMPTS) {
        db.prepare('UPDATE mobile_users SET failed_attempts = 0, locked_until = ? WHERE id = ?')
          .run(now() + LOCK_DURATION_MS, user.id);
      } else {
        db.prepare('UPDATE mobile_users SET failed_attempts = ? WHERE id = ?').run(attempts, user.id);
      }
      return fail(res, 401, 'invalid_credentials', '用户名或密码错误');
    }
    db.prepare('UPDATE mobile_users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?')
      .run(now(), user.id);
    res.json(issueSession(req, user.id));
  });

  router.post('/refresh', (req: Request, res: Response) => {
    if (rejectIfLimited(res, refreshLimiter(req.ip ?? 'unknown'))) return;
    const refreshToken = String(req.body?.refreshToken ?? '');
    if (!refreshToken) return fail(res, 401, 'invalid_refresh_token', '刷新令牌无效');
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const raw = db
      .prepare('SELECT * FROM mobile_refresh_tokens WHERE token_hash = ?')
      .get(tokenHash);
    if (!raw) return fail(res, 401, 'invalid_refresh_token', '刷新令牌无效');
    const row = parseMobileRefreshTokenRow(raw);
    const userId = row.user_id;
    if (row.revoked_at) {
      // 已撤销的令牌被再次使用：按复用攻击处理，撤销该用户全部未撤销的刷新令牌。
      db.prepare('UPDATE mobile_refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
        .run(now(), userId);
      return fail(res, 401, 'token_reused', '刷新令牌已失效，请重新登录');
    }
    const account = parseRow<{ disabled: number }>(
      requireRow(db.prepare('SELECT disabled FROM mobile_users WHERE id = ?').get(userId), `mobile_users(${userId})`),
      'mobile_users',
      { disabled: 'number' },
    );
    if (account.disabled) {
      db.prepare('UPDATE mobile_refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
        .run(now(), userId);
      return fail(res, 403, 'account_disabled', '账号已被禁用，请联系管理员');
    }
    if (row.expires_at <= now()) {
      return fail(res, 401, 'expired', '登录已过期，请重新登录');
    }
    res.json(issueSession(req, userId, tokenHash));
  });

  router.post('/logout', (req: Request, res: Response) => {
    const refreshToken = String(req.body?.refreshToken ?? '');
    if (refreshToken) {
      const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
      db.prepare('UPDATE mobile_refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
        .run(now(), tokenHash);
    }
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: Request, res: Response) => {
    const raw = db
      .prepare('SELECT * FROM mobile_users WHERE id = ?')
      .get(req.auth!.userId);
    if (raw === undefined) return fail(res, 401, 'unauthorized', '请先登录');
    const user = parseMobileUserRow(raw);
    res.json({ account: accountOf(user) });
  });

  return router;
}
