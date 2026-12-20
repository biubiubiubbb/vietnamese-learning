/**
 * 移动端 API 的环境变量配置。
 * 额度按 IP 计数，窗口为 1 小时；变量名与默认值写在 AGENTS.md。
 */

const HOUR_MS = 60 * 60 * 1000;

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export const REGISTER_LIMIT_PER_HOUR = intFromEnv('MOBILE_REGISTER_LIMIT_PER_HOUR', 10);
export const LOGIN_LIMIT_PER_HOUR = intFromEnv('MOBILE_LOGIN_LIMIT_PER_HOUR', 30);
export const REFRESH_LIMIT_PER_HOUR = intFromEnv('MOBILE_REFRESH_LIMIT_PER_HOUR', 60);
export const RATE_LIMIT_WINDOW_MS = HOUR_MS;

/** 缺省只允许本机已登记的前端端口，不做全开 CORS。 */
export const DEFAULT_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:8081',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:8081',
];

export const CORS_ORIGINS = (() => {
  const raw = process.env.CORS_ORIGINS?.trim();
  if (!raw) return DEFAULT_CORS_ORIGINS;
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
})();
