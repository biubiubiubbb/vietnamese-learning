import express from 'express';
import type { Request, Response } from 'express';
import { now } from '@viet/shared/server/db';
import { db } from './db';
import { parseDictRow, parseTranslateCacheRow } from './rows';

export const translateRouter = express.Router();

const MAX_CHARS = 2000;
const PER_MINUTE = 30;
const PER_HOUR = 300;
const UPSTREAM_TIMEOUT = 8000;
const DICT_TTL = 30_000;
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;

type Lang = 'zh' | 'vi';
type Direction = 'auto' | 'zh2vi' | 'vi2zh';

const CJK = /[\u4e00-\u9fff]/;

/** 自动判断只看字符构成：有汉字判中文，只有拉丁字母判越南语。 */
function detectLang(text: string): Lang {
  if (CJK.test(text)) return 'zh';
  if (/[a-zA-Zàáâãèéêìíòóôõùúýăđĩũơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) return 'vi';
  return 'zh';
}

function normalize(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[\s。！？!?.,，、;；:：…]+$/g, '')
    .trim()
    .toLowerCase();
}

/* ---------- 限流：按 IP 的分钟/小时双窗口 ---------- */

const hits = new Map<string, number[]>();

function rateLimited(ip: string): { retryAfter: number } | null {
  const current = Date.now();
  const recent = (hits.get(ip) ?? []).filter((at) => current - at < 60 * 60 * 1000);
  const lastMinute = recent.filter((at) => current - at < 60 * 1000);

  if (lastMinute.length >= PER_MINUTE) {
    const oldest = lastMinute[0];
    return { retryAfter: Math.max(1, Math.ceil((60 * 1000 - (current - oldest)) / 1000)) };
  }
  if (recent.length >= PER_HOUR) {
    const oldest = recent[0];
    return { retryAfter: Math.max(1, Math.ceil((60 * 60 * 1000 - (current - oldest)) / 1000)) };
  }

  recent.push(current);
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [key, list] of hits) {
      if (list.every((at) => current - at >= 60 * 60 * 1000)) hits.delete(key);
    }
  }
  return null;
}

/* ---------- 本地词库兜底 ---------- */

let dictionary: { vi2zh: Map<string, string>; zh2vi: Map<string, string>; loadedAt: number } | null = null;

function getDictionary() {
  if (dictionary && Date.now() - dictionary.loadedAt < DICT_TTL) return dictionary;
  const vi2zh = new Map<string, string>();
  const zh2vi = new Map<string, string>();

  const vocab = db.prepare('SELECT vi, zh FROM vocab WHERE deleted_at IS NULL').all().map(parseDictRow);
  for (const row of vocab) {
    vi2zh.set(normalize(row.vi), row.zh);
    zh2vi.set(normalize(row.zh), row.vi);
  }

  const sentences = db.prepare('SELECT vi, zh FROM sentences WHERE deleted_at IS NULL').all().map(parseDictRow);
  for (const row of sentences) {
    vi2zh.set(normalize(row.vi), row.zh);
    zh2vi.set(normalize(row.zh), row.vi);
  }

  dictionary = { vi2zh, zh2vi, loadedAt: Date.now() };
  return dictionary;
}

function lookupDictionary(text: string, from: Lang): string | null {
  const dict = getDictionary();
  const key = normalize(text);
  if (!key) return null;
  return (from === 'zh' ? dict.zh2vi : dict.vi2zh).get(key) ?? null;
}

/* ---------- 翻译服务 ---------- */

/** 超长文本按句子/空格切块，满足免费翻译接口的单次长度限制。 */
function splitText(text: string, size: number): string[] {
  const chars = Array.from(text);
  if (chars.length <= size) return [text];
  const chunks: string[] = [];
  let rest = chars;
  while (rest.length > size) {
    let cut = size;
    for (let index = size; index > size * 0.5; index -= 1) {
      if (/[。！？.!?；;\s]/.test(rest[index - 1])) {
        cut = index;
        break;
      }
    }
    chunks.push(rest.slice(0, cut).join('').trim());
    rest = rest.slice(cut);
  }
  if (rest.length > 0 && rest.join('').trim()) chunks.push(rest.join('').trim());
  return chunks.filter(Boolean);
}

function langPair(from: Lang): string {
  return from === 'zh' ? 'zh-CN' : 'vi';
}

/** MyMemory：国内可直连，单次请求有长度上限，长文本分块翻译。 */
async function translateMyMemory(text: string, from: Lang, to: Lang): Promise<string> {
  const pair = `${langPair(from)}|${langPair(to)}`;
  const parts: string[] = [];
  for (const chunk of splitText(text, 450)) {
    const response = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(pair)}`,
      { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT) },
    );
    if (!response.ok) throw new Error(`MyMemory ${response.status}`);
    const data = (await response.json()) as {
      responseStatus?: number | string;
      responseDetails?: string;
      responseData?: { translatedText?: string };
    };
    if (Number(data?.responseStatus ?? 0) !== 200) {
      throw new Error(data?.responseDetails || 'MyMemory 请求失败');
    }
    const translated = String(data?.responseData?.translatedText ?? '').trim();
    if (!translated) throw new Error('MyMemory 返回空结果');
    parts.push(translated);
  }
  return parts.join(' ');
}

async function translateGoogle(text: string, from: Lang, to: Lang): Promise<string> {
  const response = await fetch(
    'https://translate.googleapis.com/translate_a/single'
    + `?client=gtx&sl=${langPair(from)}&tl=${langPair(to)}&dt=t&q=${encodeURIComponent(text)}`,
    { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT) },
  );
  if (!response.ok) throw new Error(`Google 翻译 ${response.status}`);
  const data = (await response.json()) as unknown;
  const segments = Array.isArray(data) && Array.isArray(data[0]) ? (data[0] as unknown[]) : [];
  const translated = segments
    .map((segment) => (Array.isArray(segment) ? String(segment[0] ?? '') : ''))
    .join('')
    .trim();
  if (!translated) throw new Error('Google 翻译返回空结果');
  return translated;
}

async function translateLibre(url: string, text: string, from: Lang, to: Lang): Promise<string> {
  const response = await fetch(`${url}/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: text, source: from, target: to, format: 'text' }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
  });
  if (!response.ok) throw new Error(`LibreTranslate ${response.status}`);
  const data = (await response.json()) as { translatedText?: string };
  const translated = String(data?.translatedText ?? '').trim();
  if (!translated) throw new Error('LibreTranslate 返回空结果');
  return translated;
}

/**
 * 依次尝试可用的翻译服务。默认先用国内可直连的 MyMemory，再退回 Google；
 * 配置 TRANSLATE_API_URL 时只走自建 LibreTranslate 兼容服务。
 */
async function translateRemote(text: string, from: Lang, to: Lang): Promise<string> {
  const custom = process.env.TRANSLATE_API_URL?.trim().replace(/\/$/, '');
  const preferred = process.env.TRANSLATE_PROVIDER?.trim().toLowerCase();
  const providers = custom
    ? ['libre' as const]
    : preferred === 'google'
      ? ['google' as const]
      : preferred === 'mymemory'
        ? ['mymemory' as const]
        : (['mymemory', 'google'] as const);

  const failures: string[] = [];
  for (const provider of providers) {
    try {
      if (provider === 'libre' && custom) return await translateLibre(custom, text, from, to);
      if (provider === 'mymemory') return await translateMyMemory(text, from, to);
      if (provider === 'google') return await translateGoogle(text, from, to);
    } catch (error) {
      failures.push(`${provider}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(failures.join(' | '));
}

function readCache(text: string, from: Lang, to: Lang): string | null {
  const raw = db
    .prepare(
      'SELECT translated FROM translate_cache WHERE source_lang = ? AND target_lang = ? AND source_text = ? AND updated_at > ?',
    )
    .get(from, to, text, now() - CACHE_TTL);
  return raw === undefined ? null : parseTranslateCacheRow(raw).translated;
}

function writeCache(text: string, from: Lang, to: Lang, translated: string): void {
  db.prepare(`
    INSERT INTO translate_cache (source_lang, target_lang, source_text, translated, provider, updated_at)
    VALUES (?, ?, ?, ?, 'machine', ?)
    ON CONFLICT (source_lang, target_lang, source_text)
    DO UPDATE SET translated = excluded.translated, provider = excluded.provider, updated_at = excluded.updated_at
  `).run(from, to, text, translated, now());
}

translateRouter.post('/', async (req: Request, res: Response) => {
  const text = String(req.body?.text ?? '').trim();
  const direction = String(req.body?.direction ?? 'auto') as Direction;

  if (!text) {
    res.status(400).json({ error: '请输入要翻译的内容' });
    return;
  }
  if (Array.from(text).length > MAX_CHARS) {
    res.status(400).json({ error: `单次最多 ${MAX_CHARS} 字，请分段翻译` });
    return;
  }
  if (!['auto', 'zh2vi', 'vi2zh'].includes(direction)) {
    res.status(400).json({ error: '不支持的翻译方向' });
    return;
  }

  const limited = rateLimited(req.ip ?? 'unknown');
  if (limited) {
    res.setHeader('Retry-After', String(limited.retryAfter));
    res.status(429).json({ error: '请求太频繁，稍后再试', retryAfter: limited.retryAfter });
    return;
  }

  const detected = detectLang(text);
  const from: Lang = direction === 'auto' ? detected : direction === 'zh2vi' ? 'zh' : 'vi';
  const to: Lang = from === 'zh' ? 'vi' : 'zh';

  const cached = readCache(text, from, to);
  if (cached) {
    res.json({ translated: cached, from, to, provider: 'machine', cached: true });
    return;
  }

  try {
    const translated = await translateRemote(text, from, to);
    writeCache(text, from, to, translated);
    res.json({ translated, from, to, provider: 'machine', cached: false });
    return;
  } catch (error) {
    console.warn(`[translate] 在线翻译失败：${error instanceof Error ? error.message : String(error)}`);
    const local = lookupDictionary(text, from);
    if (local) {
      res.json({ translated: local, from, to, provider: 'dictionary', cached: false });
      return;
    }
    res.status(502).json({ error: '翻译服务暂时不可用，请稍后重试' });
  }
});
