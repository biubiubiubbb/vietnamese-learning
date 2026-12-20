import crypto from 'node:crypto';

const ISSUER = 'viet-mobile';
const ACCESS_TTL_SECONDS = 30 * 60;

let warnedDevSecret = false;

/** 生产环境必须显式提供 JWT_SECRET，启动时就拦截，避免回退到开发默认密钥。 */
export function assertJwtSecretConfigured(): void {
  if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
    console.error('[mobile-api] NODE_ENV=production 但未设置 JWT_SECRET，拒绝启动');
    process.exit(1);
  }
}

function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET 未设置，生产环境拒绝启动');
  }
  if (!warnedDevSecret) {
    warnedDevSecret = true;
    console.warn('[mobile-api] 未设置 JWT_SECRET，使用开发默认密钥（仅限本地开发）');
  }
  return 'mobile-dev-secret';
}

function encodeJson(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

export function signAccessToken(userId: number): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = encodeJson({ alg: 'HS256', typ: 'JWT' });
  const payload = encodeJson({
    sub: String(userId),
    type: 'access',
    iat: nowSeconds,
    exp: nowSeconds + ACCESS_TTL_SECONDS,
    iss: ISSUER,
  });
  const signingInput = `${header}.${payload}`;
  const signature = crypto.createHmac('sha256', getSecret()).update(signingInput).digest('base64url');
  return `${signingInput}.${signature}`;
}

export function verifyAccessToken(token: string): number | null {
  try {
    const parts = String(token ?? '').split('.');
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    const expected = crypto.createHmac('sha256', getSecret()).update(`${header}.${payload}`).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(expected, actual)) return null;

    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (data.iss !== ISSUER || data.type !== 'access') return null;
    const sub = Number(data.sub);
    if (!Number.isInteger(sub) || String(data.sub) !== String(sub)) return null;
    const exp = Number(data.exp);
    if (!Number.isInteger(exp) || exp <= Math.floor(Date.now() / 1000)) return null;
    return sub;
  } catch {
    return null;
  }
}