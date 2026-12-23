import type { AccountDto, AuthSessionDto } from '@viet/mobile-contracts';
import { storage } from './storage';

/** 后端地址：优先读环境变量，默认本地移动端 API。 */
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:3001').replace(/\/+$/, '');

/** SecureStore 里只存 refreshToken 与账号信息，accessToken 仅留在内存。 */
const SESSION_STORAGE_KEY = 'viet.mobile.session';

/** 单机设备标识，随进程生成即可，用于后端区分设备上的会话。 */
const DEVICE_ID = `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

type StoredSession = {
  refreshToken: string;
  account: AccountDto;
};

/** 统一接口错误：页面可直接展示 message，也可以按 code 分支处理。 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
/** 并发 401 时只允许发起一次 refresh，其余请求等待同一个 Promise。 */
let pendingRefresh: Promise<AuthSessionDto> | null = null;
let sessionExpiredHandler: (() => void) | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

/** 由 SessionProvider 注册：refresh 彻底失败时自动退回登录页。 */
export function setSessionExpiredHandler(handler: (() => void) | null): void {
  sessionExpiredHandler = handler;
}

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-device-id': DEVICE_ID,
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

async function readJson<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function errorFromResponse(response: Response, payload: unknown): ApiError {
  const body = payload as { error?: { code?: string; message?: string } } | null;
  const message = body?.error?.message || `请求失败（${response.status}）`;
  const code = body?.error?.code || 'unknown_error';
  return new ApiError(message, response.status, code);
}

/** 用 refreshToken 换一套新的会话（后端会轮换 refreshToken）。 */
async function requestRefreshSession(token: string): Promise<AuthSessionDto> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-id': DEVICE_ID },
      body: JSON.stringify({ refreshToken: token }),
    });
  } catch {
    throw new ApiError('网络连接失败，请检查网络后重试', 0, 'network_error');
  }
  const payload = await readJson<AuthSessionDto | { error: { code: string; message: string } }>(response);
  if (!response.ok) throw errorFromResponse(response, payload);
  return payload as AuthSessionDto;
}

/** 单飞刷新：多个 401 请求共享同一次 refresh。 */
function refreshSession(): Promise<AuthSessionDto> {
  if (!refreshToken) {
    return Promise.reject(new ApiError('登录已过期，请重新登录', 401, 'no_refresh_token'));
  }
  if (!pendingRefresh) {
    const token = refreshToken;
    pendingRefresh = requestRefreshSession(token).finally(() => {
      pendingRefresh = null;
    });
  }
  return pendingRefresh;
}

/** 带鉴权的请求：401 时自动刷新并重试一次。raw 用于音频等非 JSON 资源。 */
export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: { raw?: boolean; customFetch?: typeof fetch } = {},
): Promise<T> {
  const send = async (): Promise<Response> => {
    const headers = buildHeaders();
    if (init.headers) Object.assign(headers, init.headers as Record<string, string>);
    try {
      return await (options.customFetch ?? fetch)(`${API_BASE_URL}${path}`, { ...init, headers });
    } catch {
      throw new ApiError('网络连接失败，请检查网络后重试', 0, 'network_error');
    }
  };

  let response = await send();

  // /auth/ 接口的 401 是业务错误（密码错误、refresh 失效等），不触发自动刷新。
  if (response.status === 401 && !path.startsWith('/api/v1/auth/')) {
    try {
      const session = await refreshSession();
      await saveSession(session);
      response = await send();
    } catch {
      await clearSession();
      sessionExpiredHandler?.();
      throw new ApiError('登录已过期，请重新登录', 401, 'session_expired');
    }
  }

  if (options.raw) {
    if (!response.ok) throw new ApiError(`音频请求失败（${response.status}）`, response.status, 'audio_error');
    return response as T;
  }
  const payload = await readJson<T | { error: { code: string; message: string } }>(response);
  if (!response.ok) throw errorFromResponse(response, payload);
  return payload as T;
}

/** 保存会话：accessToken 只在内存，refreshToken 与账号写入 SecureStore。 */
export async function saveSession(session: AuthSessionDto): Promise<void> {
  accessToken = session.accessToken;
  refreshToken = session.refreshToken;
  const stored: StoredSession = { refreshToken: session.refreshToken, account: session.account };
  try {
    await storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // 持久化失败不影响本次会话继续使用。
  }
}

/** 冷启动恢复登录：用磁盘上的 refreshToken 换取新会话。 */
export async function restoreSession(): Promise<AccountDto | null> {
  let stored: StoredSession | null = null;
  try {
    const raw = await storage.getItem(SESSION_STORAGE_KEY);
    stored = raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    stored = null;
  }
  if (!stored?.refreshToken) return null;

  refreshToken = stored.refreshToken;
  try {
    const session = await refreshSession();
    await saveSession(session);
    return session.account;
  } catch {
    await clearSession();
    return null;
  }
}

/** 清空内存与本地会话，并尽力通知后端吊销 refreshToken。 */
export async function clearSession(): Promise<void> {
  const token = refreshToken;
  accessToken = null;
  refreshToken = null;
  pendingRefresh = null;
  try {
    await storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // 本地清理失败也继续走后面的远程登出。
  }
  if (!token) return;
  try {
    await fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-id': DEVICE_ID },
      body: JSON.stringify({ refreshToken: token }),
    });
  } catch {
    // 离线登出无需报错，本地会话已清空。
  }
}
