import { useEffect, useRef, useState } from 'react';
import { apiUrl } from '../lib/apiBase';
import { speak, stopSpeaking } from '../lib/speech';

type Direction = 'auto' | 'zh2vi' | 'vi2zh';
type Lang = 'zh' | 'vi';

interface TranslateResult {
  translated: string;
  from: Lang;
  to: Lang;
  provider: 'machine' | 'dictionary';
  cached: boolean;
}

interface HistoryItem {
  text: string;
  translated: string;
  from: Lang;
  to: Lang;
  at: number;
}

interface TranslateError {
  message: string;
  retryAfter?: number;
}

const MAX_CHARS = 2000;
const HISTORY_KEY = 'vi-translate-history';
const HISTORY_LIMIT = 20;

function detectLang(text: string): Lang {
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/[a-zA-Zàáâãèéêìíòóôõùúýăđĩũơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) return 'vi';
  return 'zh';
}

function readHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as HistoryItem[];
    return Array.isArray(parsed) ? parsed.slice(0, HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

function writeHistory(items: HistoryItem[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
  } catch {
    /* 存储不可用时忽略 */
  }
}

function directionLabel(from: Lang, direction: Direction) {
  const base = from === 'zh' ? '中文 → 越南语' : '越南语 → 中文';
  return direction === 'auto' ? `自动识别：${base}` : base;
}

function looksVietnamese(text: string) {
  return detectLang(text) === 'vi';
}

export default function TranslateWidget() {
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<Direction>('auto');
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<TranslateResult | null>(null);
  const [error, setError] = useState<TranslateError | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    setHistory(readHistory());
  }, []);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        fabRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopSpeaking();
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const chars = Array.from(text).length;
  const tooLong = chars > MAX_CHARS;
  const canTranslate = text.trim().length > 0 && !tooLong && status !== 'loading';

  const pushHistory = (item: HistoryItem) => {
    setHistory((previous) => {
      const next = [item, ...previous.filter((entry) => entry.text !== item.text)].slice(0, HISTORY_LIMIT);
      writeHistory(next);
      return next;
    });
  };

  const translate = async () => {
    const value = text.trim();
    if (!value || tooLong) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('loading');
    setError(null);
    setCopied(false);

    try {
      const response = await fetch(apiUrl('/api/translate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: value, direction }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null) as (TranslateResult & { error?: string; retryAfter?: number }) | null;

      if (!response.ok || !data?.translated) {
        const failure: TranslateError = {
          message: data?.error ?? '没翻成，请稍后再试',
          retryAfter: data?.retryAfter,
        };
        setError(failure);
        setStatus('error');
        return;
      }

      setResult(data);
      setStatus('done');
      pushHistory({ text: value, translated: data.translated, from: data.from, to: data.to, at: Date.now() });
    } catch (caught) {
      if ((caught as Error)?.name === 'AbortError') {
        setStatus('idle');
        return;
      }
      setError({ message: '网络不太顺，没翻成' });
      setStatus('error');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus('idle');
  };

  const copyResult = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.translated);
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1200);
    } catch {
      const node = document.getElementById('tw-result-text');
      if (node) window.getSelection()?.selectAllChildren(node);
    }
  };

  const speakResult = () => {
    if (!result) return;
    if (result.to === 'vi') {
      void speak(result.translated);
      return;
    }
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(result.translated);
    utterance.lang = 'zh-CN';
    speechSynthesis.speak(utterance);
  };

  const effectiveFrom: Lang = result?.from
    ?? (direction === 'zh2vi' ? 'zh' : direction === 'vi2zh' ? 'vi' : detectLang(text));

  const swap = () => {
    setDirection(effectiveFrom === 'zh' ? 'vi2zh' : 'zh2vi');
    if (result) {
      setText(result.translated);
      setResult(null);
      setStatus('idle');
      setError(null);
    }
  };

  const reset = () => {
    cancel();
    setText('');
    setResult(null);
    setError(null);
    setStatus('idle');
    inputRef.current?.focus();
  };

  const loadHistory = (item: HistoryItem) => {
    cancel();
    setText(item.text);
    setResult({ translated: item.translated, from: item.from, to: item.to, provider: 'machine', cached: true });
    setStatus('done');
    setError(null);
  };

  const clearHistory = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setHistory([]);
    writeHistory([]);
    setConfirmClear(false);
  };

  return (
    <>
      {!open && (
        <button
          ref={fabRef}
          type="button"
          className="tw-fab"
          aria-label="打开中越翻译"
          aria-expanded={false}
          aria-controls="translate-panel"
          onClick={() => setOpen(true)}
        >
          <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <path d="M6.5 19.5C8 12.8 13.4 8.5 20 8.5s12 4.3 13.5 11z" fill="var(--orange)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
            <path d="M5.2 19.6h29.6" stroke="var(--ink)" strokeWidth="2.4" strokeLinecap="round" />
            <rect x="10.5" y="22.5" width="19" height="12.4" rx="5" fill="var(--card)" stroke="var(--ink)" strokeWidth="2" />
            <path d="M16 27.2h8M16 30.6h5" stroke="var(--ink)" strokeWidth="1.7" strokeLinecap="round" />
            <circle cx="31.4" cy="12.6" r="3.1" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="1.6" />
          </svg>
          <span className="tw-dot" aria-hidden="true" />
        </button>
      )}

      {open && (
        <div className="tw-panel" id="translate-panel" role="dialog" aria-modal="false" aria-label="中越翻译">
          <div className="tw-head">
            <span className="tw-title">翻译</span>
            <button type="button" className="tw-icon-btn" title="清空" aria-label="清空输入与结果" onClick={reset}>⌫</button>
            <button
              type="button"
              className="tw-icon-btn"
              title="关闭"
              aria-label="关闭翻译"
              onClick={() => {
                setOpen(false);
                fabRef.current?.focus();
              }}
            >
              ×
            </button>
          </div>

          <div className="tw-dirs">
            <div className="tw-seg" role="group" aria-label="翻译方向">
              {([['auto', '自动'], ['zh2vi', '中 → 越'], ['vi2zh', '越 → 中']] as Array<[Direction, string]>).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={direction === value ? 'on' : ''}
                  aria-pressed={direction === value}
                  onClick={() => setDirection(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="tw-swap" title="交换方向" aria-label="交换翻译方向" onClick={swap}>⇄</button>
          </div>

          <div className="tw-body">
            <div className="tw-input-wrap">
              <textarea
                ref={inputRef}
                value={text}
                className="tw-input"
                placeholder="输入或粘贴中文 / 越南语…"
                aria-label="待翻译文本"
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (canTranslate) void translate();
                  }
                }}
              />
              <span className={`tw-counter${tooLong ? ' over' : ''}`}>{chars} / {MAX_CHARS}</span>
            </div>

            <div className="tw-actions">
              <button type="button" className="tw-btn tw-btn-primary" disabled={!canTranslate} onClick={() => void translate()}>
                {status === 'loading' ? '翻译中…' : '翻译'}
              </button>
              <button
                type="button"
                className="tw-btn tw-btn-ghost"
                onClick={async () => {
                  try {
                    const clip = await navigator.clipboard.readText();
                    if (clip) setText(clip.slice(0, MAX_CHARS + 200));
                  } catch {
                    setError({ message: '浏览器未授权读取剪贴板，请手动粘贴' });
                    setStatus('error');
                  }
                }}
              >
                粘贴
              </button>
              <span className="tw-hint">Enter 翻译 · Shift+Enter 换行</span>
            </div>

            <div className="tw-result-area" aria-live="polite">
              {tooLong && (
                <div className="tw-result is-fallback">
                  <div className="tw-result-head">超出 {MAX_CHARS} 字</div>
                  <div className="tw-result-note">请删减后再翻译，本次输入不会被截断。</div>
                </div>
              )}

              {!tooLong && status === 'loading' && (
                <div className="tw-result">
                  <div className="tw-result-head">翻译中…</div>
                  <div className="tw-skeleton" style={{ width: '88%' }} />
                  <div className="tw-skeleton" style={{ width: '72%' }} />
                  <div className="tw-skeleton" style={{ width: '46%', marginBottom: 0 }} />
                  <div className="tw-result-tools">
                    <button type="button" className="tw-btn tw-btn-ghost tw-btn-sm" onClick={cancel}>取消</button>
                  </div>
                </div>
              )}

              {!tooLong && status === 'error' && error && (
                <div className="tw-result is-error">
                  <div className="tw-result-head">
                    {error.retryAfter ? `请求太频繁，${error.retryAfter} 秒后可试` : '翻译失败'}
                  </div>
                  <div className="tw-result-text" style={{ fontSize: 13.5 }}>{error.message}</div>
                  <div className="tw-result-tools">
                    <button type="button" className="tw-btn tw-btn-sm" onClick={() => void translate()}>重试</button>
                  </div>
                </div>
              )}

              {!tooLong && status === 'done' && result && (
                <div className={`tw-result${result.provider === 'dictionary' ? ' is-fallback' : ''}`}>
                  <div className="tw-result-head">{directionLabel(result.from, direction)}</div>
                  <div className="tw-result-text" id="tw-result-text" lang={result.to}>
                    {result.translated}
                  </div>
                  {result.provider === 'dictionary' && (
                    <div className="tw-result-note">在线翻译暂时不可用，以上为站内词库释义。</div>
                  )}
                  {direction === 'zh2vi' && looksVietnamese(text) && (
                    <div className="tw-result-note">输入看起来是越南语，可点 ⇄ 交换方向。</div>
                  )}
                  <div className="tw-result-tools">
                    <button type="button" className="tw-icon-btn" title={copied ? '已复制' : '复制'} aria-label="复制译文" onClick={() => void copyResult()}>
                      {copied ? '✓' : '⧉'}
                    </button>
                    <button type="button" className="tw-icon-btn" title="朗读译文" aria-label="朗读译文" onClick={speakResult}>♪</button>
                    <span className="tw-source">{result.provider === 'dictionary' ? '词库释义' : result.cached ? '已缓存' : '在线翻译'}</span>
                  </div>
                </div>
              )}
            </div>

            {history.length > 0 && (
              <div className="tw-history">
                <div className="tw-history-head">
                  <span>最近翻译</span>
                  {confirmClear ? (
                    <span className="tw-history-confirm">
                      <button type="button" className="tw-btn tw-btn-sm tw-btn-danger" onClick={clearHistory}>确认清空</button>
                      <button type="button" className="tw-btn tw-btn-sm tw-btn-ghost" onClick={() => setConfirmClear(false)}>取消</button>
                    </span>
                  ) : (
                    <button type="button" className="tw-link" onClick={clearHistory}>清空</button>
                  )}
                </div>
                {history.map((item) => (
                  <button type="button" className="tw-history-item" key={`${item.at}-${item.text}`} onClick={() => loadHistory(item)}>
                    <span className="tw-history-src">{item.text}</span>
                    <span className="tw-history-arrow">→</span>
                    <span className="tw-history-dst">{item.translated}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
