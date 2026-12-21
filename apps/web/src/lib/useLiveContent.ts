import { useCallback, useEffect, useState } from 'react';
import { apiUrl } from './apiBase';
import { fetchLiveContent, type LiveContent } from './liveContent';

export type LiveContentStatus = 'loading' | 'ready' | 'error';

export interface LiveContentState {
  status: LiveContentStatus;
  content: LiveContent | null;
  error: string | null;
  reload: () => void;
}

/** 进入练习页时拉取实时内容：loading / error / ready 三态明确，失败时可重试。 */
export function useLiveContent(): LiveContentState {
  const [status, setStatus] = useState<LiveContentStatus>('loading');
  const [content, setContent] = useState<LiveContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    fetchLiveContent(apiUrl('/api/content'))
      .then((next) => {
        if (cancelled) return;
        setContent(next);
        setStatus('ready');
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setContent(null);
        setError(cause instanceof Error && cause.message ? cause.message : '内容接口不可用');
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { status, content, error, reload };
}
