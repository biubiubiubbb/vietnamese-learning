import { useEffect, useRef, useState } from 'react';
import { apiUrl } from '../lib/apiBase';
import { speak, stopSpeaking } from '../lib/speech';
import Icon from './Icons';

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

export default function TranslateWidget({ open, setOpen, triggerRef: sourceRef }: { open: boolean; setOpen: (value: boolean) => void; triggerRef: { current: HTMLElement | null } }) {
  const [direction, setDirection] = useState<Direction>('auto');
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<TranslateResult | null>(null);
  const [error, setError] = useState<TranslateError | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [view, setView] = useState<'translate' | 'history'>('translate');
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    setHistory(readHistory());
  }, []);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = sourceRef.current ?? (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : document.querySelector<HTMLElement>('.translate-trigger'));
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, [tabindex="0"]')];
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      stopSpeaking();
      triggerRef.current?.focus();
    };
  }, [open, sourceRef]);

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
  const detected = detectLang(text);
  const from: Lang = direction === 'zh2vi' ? 'zh' : direction === 'vi2zh' ? 'vi' : detected;
  const to: Lang = from === 'zh' ? 'vi' : 'zh';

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
        setError({ message: data?.error ?? '没翻成，请稍后再试', retryAfter: data?.retryAfter });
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
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      const node = document.getElementById('tw-result-text');
      if (node) window.getSelection()?.selectAllChildren(node);
    }
  };

  const speakText = (value: string, language: Lang) => {
    if (language === 'vi') {
      void speak(value);
      return;
    }
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(value);
    utterance.lang = 'zh-CN';
    speechSynthesis.speak(utterance);
  };

  const speakResult = () => {
    if (result) speakText(result.translated, result.to);
  };

  const swap = () => {
    setDirection(result ? result.to === 'zh' ? 'zh2vi' : 'vi2zh' : from === 'zh' ? 'vi2zh' : 'zh2vi');
    setResult(null);
    setStatus('idle');
    setError(null);
    setCopied(false);
    if (result) setText(result.translated);
    inputRef.current?.focus();
  };

  const reset = () => {
    cancel();
    setText('');
    setResult(null);
    setError(null);
    setStatus('idle');
    inputRef.current?.focus();
  };

  const paste = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip) return;
      setText(clip.slice(0, MAX_CHARS + 200));
      setResult(null);
      setStatus('idle');
      setError(null);
      inputRef.current?.focus();
    } catch {
      setError({ message: '浏览器未授权读取剪贴板，请手动粘贴' });
      setStatus('error');
    }
  };

  const loadHistory = (item: HistoryItem) => {
    cancel();
    setText(item.text);
    setDirection(item.from === 'zh' ? 'zh2vi' : 'vi2zh');
    setResult({ translated: item.translated, from: item.from, to: item.to, provider: 'machine', cached: true });
    setStatus('done');
    setError(null);
    setView('translate');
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
      {open && (
        <div ref={panelRef} className="tw-panel" id="translate-panel" role="dialog" aria-modal="false" aria-label="中越翻译">
          <div className="tw-head">
            <span className="tw-title"><i aria-hidden="true" />中越翻译</span>
            <div className="tw-head-tools">
              <button
                type="button"
                className={`tw-icon-btn${view === 'history' ? ' on' : ''}`}
                title={view === 'history' ? '返回翻译' : '最近翻译'}
                aria-label={view === 'history' ? '返回翻译' : '最近翻译'}
                aria-pressed={view === 'history'}
                onClick={() => {
                  setView(view === 'history' ? 'translate' : 'history');
                  setConfirmClear(false);
                }}
              >
                <Icon name="history" size={19} />
                {history.length > 0 && <span className="tw-history-count">{history.length}</span>}
              </button>
              <button type="button" className="tw-icon-btn" title="关闭" aria-label="关闭翻译" onClick={() => setOpen(false)}>
                <Icon name="close" size={20} />
              </button>
            </div>
          </div>

          {view === 'history' ? (
            <div className="tw-history-view">
              <div className="tw-history-head">
                <span>最近翻译 <small>{history.length} 条</small></span>
                {history.length > 0 && (confirmClear ? (
                  <span className="tw-history-confirm">
                    <button type="button" className="tw-btn tw-btn-sm tw-btn-danger" onClick={clearHistory}>确认清空</button>
                    <button type="button" className="tw-btn tw-btn-sm tw-btn-ghost" onClick={() => setConfirmClear(false)}>取消</button>
                  </span>
                ) : (
                  <button type="button" className="tw-link" onClick={clearHistory}><Icon name="trash" size={16} />清空</button>
                ))}
              </div>
              {history.length === 0 ? (
                <div className="tw-history-empty"><Icon name="history" size={32} /><strong>还没有翻译记录</strong></div>
              ) : (
                <div className="tw-history-list">
                  {history.map((item) => (
                    <div className="tw-history-row" key={`${item.at}-${item.text}`}>
                    <button type="button" className="tw-history-item" onClick={() => loadHistory(item)}>
                      <span className={`tw-history-lang ${item.from}`}>{item.from === 'zh' ? '中' : '越'}</span>
                      <span className="tw-history-copy">
                        <span className="tw-history-src">{item.text}</span>
                        <span className="tw-history-dst" lang={item.to}>{item.translated}</span>
                      </span>
                      <Icon name="arrow" size={17} />
                    </button>
                    <button type="button" className="tw-history-speak" aria-label={`朗读${item.translated}`} title="听一听" onClick={() => speakText(item.translated, item.to)}>
                      <Icon name="volume" size={18} />
                    </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="tw-dirs">
                <span className="tw-lang">{from === 'zh' ? '中文' : '越南语'}</span>
                <button type="button" className="tw-swap" title="交换方向" aria-label="交换翻译方向" onClick={swap}>
                  <Icon name="repeat" size={20} />
                </button>
                <span className="tw-lang">{to === 'zh' ? '中文' : '越南语'}</span>
              </div>

              <div className="tw-body">
                <div className={`tw-input-wrap${text ? ' has-text' : ''}`}>
                  <textarea
                    ref={inputRef}
                    value={text}
                    className="tw-input"
                    placeholder={direction === 'auto' ? '写点什么…' : from === 'zh' ? '输入中文…' : 'Nhập tiếng Việt…'}
                    aria-label="待翻译文本"
                    onChange={(event) => {
                      setText(event.target.value);
                      if (status === 'done' || status === 'error') setStatus('idle');
                      setResult(null);
                      setError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        if (canTranslate) void translate();
                      }
                    }}
                  />
                  <div className="tw-input-tools">
                    <span className={`tw-counter${tooLong ? ' over' : ''}`}>{chars > 0 ? `${chars} / ${MAX_CHARS}` : '中 ⇄ 越'}</span>
                    {text ? (
                      <button type="button" className="tw-text-tool" aria-label="清空输入与结果" title="清空" onClick={reset}><Icon name="eraser" size={17} /></button>
                    ) : (
                      <button type="button" className="tw-text-tool" aria-label="粘贴文本" title="粘贴" onClick={() => void paste()}><Icon name="clipboard" size={17} /><span>粘贴</span></button>
                    )}
                  </div>
                </div>

                {!text && status === 'idle' && (
                  <div className="tw-starters" aria-label="试试翻译">
                    {['你好', '谢谢', '很高兴认识你'].map((phrase) => (
                      <button key={phrase} type="button" onClick={() => {
                        setText(phrase);
                        setDirection('zh2vi');
                        inputRef.current?.focus();
                      }}>{phrase}<Icon name="arrow" size={13} /></button>
                    ))}
                  </div>
                )}

                <div className="tw-result-area" aria-live="polite">
                  {tooLong && (
                    <div className="tw-result is-fallback">
                      <div className="tw-result-head">超出 {MAX_CHARS} 字</div>
                      <div className="tw-result-note">请删减后再翻译，本次输入不会被截断。</div>
                    </div>
                  )}

                  {!tooLong && status === 'loading' && (
                    <div className="tw-result">
                      <div className="tw-result-head">正在翻译</div>
                      <div className="tw-skeleton" style={{ width: '88%' }} />
                      <div className="tw-skeleton" style={{ width: '62%' }} />
                      <div className="tw-result-tools"><button type="button" className="tw-btn tw-btn-ghost tw-btn-sm" onClick={cancel}>取消</button></div>
                    </div>
                  )}

                  {!tooLong && status === 'error' && error && (
                    <div className="tw-result is-error">
                      <div className="tw-result-head">{error.retryAfter ? `请等 ${error.retryAfter} 秒` : '翻译失败'}</div>
                      <div className="tw-result-note">{error.message}</div>
                      <div className="tw-result-tools"><button type="button" className="tw-btn tw-btn-sm" onClick={() => void translate()}>重试</button></div>
                    </div>
                  )}

                  {!tooLong && status === 'done' && result && (
                    <div className={`tw-result${result.provider === 'dictionary' ? ' is-fallback' : ''}`}>
                      <div className="tw-result-head">{result.to === 'vi' ? '越南语' : '中文'}</div>
                      <div className="tw-result-text" id="tw-result-text" lang={result.to}>{result.translated}</div>
                      {result.provider === 'dictionary' && <div className="tw-result-note">在线翻译暂不可用，使用站内词库。</div>}
                      <div className="tw-result-tools">
                        <button type="button" className="tw-result-tool" title="朗读译文" aria-label="朗读译文" onClick={speakResult}><Icon name="volume" size={19} /><span>听一听</span></button>
                        <button type="button" className="tw-result-tool" title={copied ? '已复制' : '复制'} aria-label="复制译文" onClick={() => void copyResult()}><Icon name={copied ? 'check' : 'copy'} size={18} /><span>{copied ? '已复制' : '复制'}</span></button>
                        <span className="tw-source">{result.provider === 'dictionary' ? '词库释义' : result.cached ? '已缓存' : '在线翻译'}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="tw-actions">
                <span className="tw-hint">↵ 翻译 · ⇧↵ 换行</span>
                <button type="button" className="tw-btn tw-btn-primary" disabled={!canTranslate} onClick={() => void translate()}>
                  {status === 'loading' ? '翻译中…' : <><span>翻译</span><Icon name="arrow" size={19} /></>}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
