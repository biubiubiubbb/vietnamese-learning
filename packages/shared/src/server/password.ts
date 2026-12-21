import crypto from 'node:crypto';

/** 新写入哈希的格式标识：`scrypt$v1$<salt>$<hash>`。 */
export const PASSWORD_HASH_FORMAT = 'scrypt$v1' as const;

export type PasswordHashFormat = 'scrypt-v1' | 'legacy-colon' | 'legacy-scrypt';

/**
 * 边界解析结果：格式识别只在 parsePasswordHash 做一次，内部校验信任这个类型，
 * 不再根据字符串长相二次判断格式。
 */
export interface ParsedPasswordHash {
  readonly format: PasswordHashFormat;
  readonly salt: string;
  readonly hash: string;
}

const SALT_BYTES = 16;
const KEY_LENGTH = 64;

/**
 * 哈希格式解析边界。兼容两种历史格式：
 * - `legacy-colon`：`<salt>:<hash>`（api 早期用户/管理员哈希）
 * - `legacy-scrypt`：`scrypt$<salt>$<hash>`（mobile-api 早期哈希）
 * - `scrypt-v1`：`scrypt$v1$<salt>$<hash>`（当前写入格式）
 * 无法识别返回 null，由调用方按校验失败处理。
 */
export function parsePasswordHash(stored: string): ParsedPasswordHash | null {
  const value = String(stored ?? '');
  const parts = value.split('$');
  if (parts.length === 4 && parts[0] === 'scrypt' && parts[1] === 'v1') {
    const salt = parts[2];
    const hash = parts[3];
    if (!salt || !hash) return null;
    return { format: 'scrypt-v1', salt, hash };
  }
  if (parts.length === 3 && parts[0] === 'scrypt') {
    const salt = parts[1];
    const hash = parts[2];
    if (!salt || !hash) return null;
    return { format: 'legacy-scrypt', salt, hash };
  }
  const colon = value.split(':');
  if (colon.length === 2 && colon[0] && colon[1]) {
    return { format: 'legacy-colon', salt: colon[0], hash: colon[1] };
  }
  return null;
}

/** 写入新哈希（scrypt$v1 格式）。全仓库唯一的哈希生成实现。 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `${PASSWORD_HASH_FORMAT}$${salt}$${hash}`;
}

function matchesParsed(password: string, parsed: ParsedPasswordHash): boolean {
  const candidate = crypto.scryptSync(password, parsed.salt, KEY_LENGTH).toString('hex');
  const expected = Buffer.from(parsed.hash, 'hex');
  const actual = Buffer.from(candidate, 'hex');
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

/** 校验密码；格式解析只在本函数入口做一次，之后走类型化结构。 */
export function verifyPassword(password: string, stored: string): boolean {
  const parsed = parsePasswordHash(stored);
  if (!parsed) return false;
  return matchesParsed(password, parsed);
}
