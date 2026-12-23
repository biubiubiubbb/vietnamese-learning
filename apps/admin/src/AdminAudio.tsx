import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, apiUrl } from './api';
import {
  AdminPage,
  Banner,
  Button,
  ConfirmDialog,
  Icon,
  IconButton,
  Loading,
  Modal,
  MoreMenu,
  Select,
  TextInput,
  useNotice,
} from './ui';

interface AudioAsset {
  id: number;
  voice: 'female' | 'male' | 'human';
  source: string;
  status: string;
  enabled: boolean;
  error?: string | null;
  updatedAt: number;
  bytes: number;
}

type AudioType = 'word' | 'sentence' | 'pronunciation';

interface AudioGroup {
  text: string;
  type: AudioType;
  zh: string;
  female: AudioAsset | null;
  male: AudioAsset | null;
  human: AudioAsset | null;
}

interface AudioList {
  items: AudioGroup[];
  total: number;
  page: number;
  pageSize: number;
}

const VOICE_LABEL: Record<string, string> = { female: '女声', male: '男声', human: '人声' };
const TYPE_LABEL: Record<AudioType, string> = { word: '单词', sentence: '句子', pronunciation: '发音' };
const TYPE_OPTIONS: Array<{ value: '' | AudioType; label: string }> = [
  { value: '', label: '全部' },
  { value: 'word', label: '单词' },
  { value: 'sentence', label: '句子' },
  { value: 'pronunciation', label: '发音' },
];

function isReady(asset: AudioAsset | null): asset is AudioAsset {
  return !!asset && asset.status === 'ready' && asset.bytes > 0;
}

function isPlayable(asset: AudioAsset | null) {
  return isReady(asset) && asset.enabled;
}

function isGenerating(asset: AudioAsset | null) {
  return !!asset && (asset.status === 'pending' || asset.status === 'generating');
}

function isFailed(asset: AudioAsset | null) {
  return !!asset && asset.status === 'failed';
}

function formatTime(seconds: number) {
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

type Voice = 'female' | 'male' | 'human';

function voiceStatus(asset: AudioAsset | null, voice: Voice) {
  if (!asset) return voice === 'human' ? '未录制' : '待生成';
  if (isGenerating(asset)) return '生成中';
  if (isFailed(asset)) return '生成失败';
  if (!asset.enabled) return '已停用';
  return isReady(asset) ? '可试听' : '待生成';
}

function VoicePreview({ voice, asset, playing, onPreview }: {
  voice: Voice;
  asset: AudioAsset | null;
  playing: boolean;
  onPreview: (asset: AudioAsset) => void;
}) {
  const playable = isPlayable(asset);
  const status = voiceStatus(asset, voice);
  return (
    <div className={`audio-voice-control${playing ? ' is-playing' : ''}${isFailed(asset) ? ' has-error' : ''}`}>
      <button type="button" className="audio-preview" disabled={!playable}
        aria-label={playing ? `停止${VOICE_LABEL[voice]}` : `试听${VOICE_LABEL[voice]}`}
        onClick={() => { if (asset) onPreview(asset); }}>
        <span className="audio-preview-icon"><Icon name={playing ? 'stop' : playable ? 'play' : isGenerating(asset) ? 'clock' : 'volume-off'} /></span>
        <span className="audio-preview-label">{VOICE_LABEL[voice]}</span>
        {playing ? <span className="audio-equalizer" aria-hidden="true"><i /><i /><i /></span> : <span className={`audio-status${playable ? ' ready' : ''}`}>{status}</span>}
      </button>
      <span className="admin-sr-only" role="status">{playing ? `正在播放${VOICE_LABEL[voice]}` : ''}</span>
    </div>
  );
}

export default function AdminAudio() {
  const [params] = useSearchParams();
  const [rows, setRows] = useState<AudioGroup[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [typeFilter, setTypeFilter] = useState<'' | AudioType>('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [recordText, setRecordText] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'review' | 'uploading'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [blobUrl, setBlobUrl] = useState('');
  const [recording, setRecording] = useState<{ blob: Blob; mime: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [previewingId, setPreviewingId] = useState<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewRef = useRef<HTMLAudioElement | null>(null);
  const previewGenerationRef = useRef(0);
  const notice = useNotice();

  const load = async (
    nextPage = page,
    filters?: { q?: string; type?: '' | AudioType; status?: string },
  ) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(nextPage));
      params.set('pageSize', String(pageSize));
      const nextQuery = filters?.q ?? query;
      const nextType = filters?.type ?? typeFilter;
      const nextStatus = filters?.status ?? status;
      if (nextStatus) params.set('status', nextStatus);
      if (nextType) params.set('type', nextType);
      if (nextQuery.trim()) params.set('q', nextQuery.trim());
      const data = await api.get<AudioList>(`/api/admin/audio?${params}`);
      setRows(data.items);
      setTotal(data.total);
      setPage(data.page);
      setPageSize(data.pageSize);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(1); }, [status, pageSize, typeFilter]);

  useEffect(() => {
    if (previewingId !== null || recordText !== null) return;
    const generating = rows.some((row) =>
      [row.female, row.male].some((asset) => isGenerating(asset)),
    );
    if (!generating) return;
    const timer = setInterval(() => { load(); }, 4000);
    return () => clearInterval(timer);
  }, [rows, page, pageSize, status, typeFilter, query, previewingId, recordText]);

  const search = () => {
    setPage(1);
    load(1);
  };

  const clearFilters = () => {
    setQuery('');
    setTypeFilter('');
    setStatus('');
    setPage(1);
    load(1, { q: '', type: '', status: '' });
  };

  const stopPreview = () => {
    previewGenerationRef.current += 1;
    const audio = previewRef.current;
    previewRef.current = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setPreviewingId(null);
  };
  const stopPreviewRef = useRef(stopPreview);
  stopPreviewRef.current = stopPreview;

  const preview = (asset: AudioAsset) => {
    if (previewingId === asset.id) { stopPreview(); return; }
    stopPreview();
    const generation = previewGenerationRef.current;
    const audio = new Audio(apiUrl(`/api/admin/audio/${asset.id}/stream`));
    previewRef.current = audio;
    setPreviewingId(asset.id);
    audio.onended = () => { if (previewRef.current === audio) stopPreview(); };
    audio.onerror = () => {
      if (previewRef.current !== audio) return;
      stopPreview();
      notice.err('音频加载失败，请重试');
    };
    void audio.play().catch((error: unknown) => {
      if (previewGenerationRef.current !== generation || previewRef.current !== audio) return;
      stopPreview();
      notice.err(error instanceof DOMException && error.name === 'NotAllowedError'
        ? '请先与页面交互，再点击试听'
        : '无法播放该音频，请重试');
    });
  };

  useEffect(() => () => { stopPreviewRef.current(); }, []);

  const systemAssets = (row: AudioGroup) => [row.female, row.male].filter((asset): asset is AudioAsset => !!asset);

  const missingVoices = (row: AudioGroup) => {
    const voices: Array<'female' | 'male'> = [];
    if (!isGenerating(row.female) && !isReady(row.female)) voices.push('female');
    if (!isGenerating(row.male) && !isReady(row.male)) voices.push('male');
    return voices;
  };

  const toggleSystem = async (row: AudioGroup) => {
    const assets = systemAssets(row);
    if (assets.length === 0) return;
    const next = !assets.every((asset) => asset.enabled);
    try {
      await Promise.all(
        assets.map((asset) => api.patch(`/api/admin/audio/${asset.id}`, { enabled: next })),
      );
      notice.ok(next ? '系统音已启用' : '系统音已停用');
      await load();
    } catch (e) {
      notice.err((e as Error).message);
    }
  };


  const regenerateRow = async (row: AudioGroup) => {
    const voices = missingVoices(row);
    if (voices.length === 0) return;
    try {
      await api.post<{ queued: number }>('/api/admin/audio/regenerate', { text: row.text, voices });
      notice.ok(`已提交${voices.map((voice) => VOICE_LABEL[voice]).join('、')}生成`);
      await load();
    } catch (e) {
      notice.err((e as Error).message);
    }
  };

  const regenerateAll = async () => {
    setConfirmingAll(false);
    setBusy(true);
    try {
      const result = await api.post<{ texts: number; queued: number }>('/api/admin/audio/regenerate-all');
      notice.ok(`已提交 ${result.queued} 个生成任务`);
      await load();
    } catch (e) {
      notice.err((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cleanupRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    setBlobUrl('');
    setRecording(null);
    setElapsed(0);
  };

  const openRecorder = (text: string) => {
    if (previewRef.current) stopPreview();
    cleanupRecording();
    setRecordText(text);
    setPhase('idle');
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        setRecording({ blob, mime });
        setBlobUrl(URL.createObjectURL(blob));
        setPhase('review');
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setElapsed(0);
      setPhase('recording');
      timerRef.current = setInterval(() => setElapsed((value) => value + 1), 1000);
    } catch (e) {
      notice.err(`无法使用麦克风：${(e as Error).message}`);
    }
  };

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    recorderRef.current?.stop();
    recorderRef.current = null;
  };

  const saveRecording = async () => {
    if (!recordText || !recording) return;
    setPhase('uploading');
    try {
      const form = new FormData();
      form.append('text', recordText);
      form.append('voice', 'human');
      form.append('file', recording.blob, `recording.${recording.mime.includes('mp4') ? 'm4a' : 'webm'}`);
      await api.upload('/api/admin/audio/record', form);
      notice.ok('人声录音已保存并替换线上音频');
      cleanupRecording();
      setRecordText(null);
      await load();
    } catch (e) {
      notice.err((e as Error).message);
      setPhase('review');
    }
  };

  const closeRecorder = () => {
    if (phase === 'recording') stopRecording();
    cleanupRecording();
    setRecordText(null);
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <AdminPage
      title="音频管理"
      actions={<Button onClick={() => setConfirmingAll(true)} loading={busy}><Icon name="refresh" />{busy ? '提交中…' : '重新生成音频'}</Button>}
    >
      {notice.notice && <Banner tone={notice.notice.tone}>{notice.notice.text}</Banner>}
      {error && <Banner tone="err">{error}</Banner>}
      <div className="admin-toolbar audio-toolbar">
        <div className="admin-search">
          <Icon name="search" />
          <TextInput value={query} onChange={setQuery} placeholder="搜索越南语或中文" onKeyDown={(event) => { if (event.key === 'Enter') search(); }} />
        </div>
        <div className="admin-seg" role="group" aria-label="内容类型">
          {TYPE_OPTIONS.map((option) => <button key={option.value || 'all'} type="button" className={`admin-seg-item${typeFilter === option.value ? ' on' : ''}`} aria-pressed={typeFilter === option.value} onClick={() => setTypeFilter(option.value)}>{option.label}</button>)}
        </div>
        <Select value={status} onChange={(value) => { setStatus(value); setPage(1); }} options={[{ value: '', label: '全部状态' }, { value: 'pending', label: '待生成' }, { value: 'missing', label: '有缺失' }, { value: 'generating', label: '生成中' }, { value: 'failed', label: '失败' }, { value: 'disabled', label: '已停用' }]} />
        <span className="admin-result-count">{total} 条</span>
      </div>

      {loading ? <Loading /> : (
        <div className="admin-table-wrap">
          <table className="admin-table audio-table">
            <thead><tr><th>内容</th><th>系统试听</th><th>人声</th><th aria-label="管理" /></tr></thead>
            <tbody>
              {rows.map((row) => {
                const system = systemAssets(row);
                const allOn = system.length > 0 && system.every((asset) => asset.enabled);
                const voices = missingVoices(row);
                const regenLabel = voices.length > 0
                  ? `补齐${voices.map((voice) => VOICE_LABEL[voice]).join('、')}`
                  : system.some((asset) => isGenerating(asset))
                    ? '系统音生成中'
                    : '女声与男声均已生成';

                return (
                  <tr key={row.text}>
                    <td>
                      <div className="audio-content">
                        <div className="vi audio-vi" title={row.text}>{row.text}</div>
                        <div className="audio-meaning">
                          {row.zh || '—'}
                          <span className={`audio-type-tag audio-type-${row.type}`}>{TYPE_LABEL[row.type]}</span>
                        </div>
                      </div>
                    </td>
                    <td className="audio-preview-cell">
                      <VoicePreview voice="female" asset={row.female} playing={previewingId === row.female?.id} onPreview={preview} />
                      <VoicePreview voice="male" asset={row.male} playing={previewingId === row.male?.id} onPreview={preview} />
                    </td>
                    <td>
                      <div className="admin-audio-human">
                        <button
                          type="button"
                          className={`admin-audio-human-preview${previewingId === row.human?.id ? ' is-playing' : ''}`}
                          aria-label={previewingId === row.human?.id ? '停止人声' : '试听人声'}
                          title={!row.human ? '尚未录音' : row.human.error ?? undefined}
                          disabled={!isPlayable(row.human)}
                          onClick={() => { if (row.human) preview(row.human); }}
                        >
                          <Icon name={previewingId === row.human?.id ? 'stop' : 'play'} />
                          {previewingId === row.human?.id ? '停止人声' : isPlayable(row.human) ? '试听人声' : voiceStatus(row.human, 'human')}
                        </button>
                        <IconButton icon="microphone" label={row.human ? '重新录制人声' : '录制人声'} onClick={() => openRecorder(row.text)} />
                        <span className="admin-sr-only" role="status">{previewingId === row.human?.id ? '正在播放人声' : ''}</span>
                      </div>
                    </td>
                    <td>
                      <MoreMenu label={`管理：${row.text}`} items={[
                        { label: regenLabel, icon: 'refresh', disabled: voices.length === 0, onSelect: () => { void regenerateRow(row); } },
                        { label: allOn ? '停用系统音' : '启用系统音', icon: 'power', disabled: system.length === 0, onSelect: () => { void toggleSystem(row); } },
                      ]} />
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4}>
                    <div className="admin-empty">
                      <span>没有符合条件的音频</span>
                      <Button variant="ghost" onClick={clearFilters}>清除筛选</Button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="admin-pagination">
        <Select value={String(pageSize)} onChange={(value) => { setPageSize(Number(value)); setPage(1); }} options={[{ value: '20', label: '20 条/页' }, { value: '50', label: '50 条/页' }, { value: '100', label: '100 条/页' }]} />
        <span>{page} / {totalPages}</span>
        <IconButton icon="chevron-left" label="上一页" disabled={page <= 1} onClick={() => { void load(Math.max(1, page - 1)); }} />
        <IconButton icon="chevron-right" label="下一页" disabled={page >= totalPages} onClick={() => { void load(Math.min(totalPages, page + 1)); }} />
      </div>

      {confirmingAll && <ConfirmDialog title="重新生成全部音频" confirmLabel="开始生成" tone="primary" busy={busy} onClose={() => setConfirmingAll(false)} onConfirm={() => { void regenerateAll(); }}><p>将覆盖全部词条、句子、对话和发音示例的系统音频，不包含人声音频。</p></ConfirmDialog>}

      {recordText !== null && (
        <Modal
          title="录音 · 人声"
          onClose={closeRecorder}
          footer={
            phase === 'review' || phase === 'uploading' ? (
              <>
                <Button onClick={closeRecorder} disabled={phase === 'uploading'}>取消</Button>
                <Button variant="primary" onClick={saveRecording} disabled={phase === 'uploading'}>
                  {phase === 'uploading' ? '保存中…' : '保存并替换'}
                </Button>
              </>
            ) : undefined
          }
        >
          <p className="vi" style={{ fontSize: 18, fontWeight: 800, marginTop: 0 }}>{recordText}</p>
          <div className="admin-recorder">
            <div className="admin-rec-time">{formatTime(elapsed)}</div>
            {phase === 'idle' && (
              <div className="admin-rec-actions">
                <Button variant="primary" onClick={startRecording}><Icon name="microphone" />开始录音</Button>
              </div>
            )}
            {phase === 'recording' && (
              <div className="admin-rec-actions">
                <span className="admin-recording-indicator" aria-label="正在录音"><Icon name="wave" /></span>
                <Button variant="danger" onClick={stopRecording}><Icon name="stop" />停止录音</Button>
              </div>
            )}
            {(phase === 'review' || phase === 'uploading') && blobUrl && (
              <>
                <audio src={blobUrl} controls style={{ width: '100%', marginTop: 8 }} />
                <div className="admin-rec-actions">
                  <Button onClick={() => { cleanupRecording(); setPhase('idle'); }} disabled={phase === 'uploading'}>重录</Button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </AdminPage>
  );
}
