import { useState, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { VOCAB, VOCAB_IDS } from '../content/vocab';
import { POS_LABEL, TAG_LABEL, TAG_COLOR, type VocabTag, type VocabItem } from '../content/types';
import { useProgress } from '../components/ProgressContext';
import { dueCards } from '../lib/progress';
import { speak } from '../lib/speech';
import SpeakButton, { type SpeakButtonHandle } from '../components/SpeakButton';
import Icon from '../components/Icons';

const ALL_TAGS = Object.keys(TAG_LABEL) as VocabTag[];

function VocabCard({ v }: { v: VocabItem }) {
  const { state } = useProgress();
  const card = state.cards[v.id];
  const speakRef = useRef<SpeakButtonHandle>(null);
  const [expanded, setExpanded] = useState(false);
  const [showMeaning, setShowMeaning] = useState(true);
  return (
    <article className={`card word-card vocab-card${expanded ? ' is-expanded' : ''}`}>
      <div className="vocab-card-top">
        <button type="button" className="vi vocab-word" onClick={() => speakRef.current?.toggle()} aria-label={`朗读 ${v.vi}`}>{v.vi}<span className="word-listen-ring" /></button>
        <SpeakButton ref={speakRef} text={v.vi} size={29} />
      </div>
      <div className="vocab-meaning-row">
        <button type="button" className={`vocab-meaning${showMeaning ? '' : ' is-hidden'}`} onClick={() => setShowMeaning((value) => !value)} aria-label={showMeaning ? '隐藏中文释义' : '显示中文释义'} aria-pressed={showMeaning}>
          {showMeaning ? v.zh : '••••••'}<Icon name={showMeaning ? 'eye' : 'eye-off'} size={17} />
        </button>
        <span className="vocab-pos"><span className="sr-only">{POS_LABEL[v.pos]}</span><span aria-hidden="true">{POS_LABEL[v.pos].slice(0, 1)}</span></span>
        {card && <span className="vocab-box" title={`Leitner 第 ${card.box} 盒`}>{Array.from({ length: 5 }, (_, i) => <i key={i} className={i < card.box ? 'filled' : ''} />)}</span>}
      </div>
      {expanded && (
        <div className="vocab-extra anim-pop">
          {v.hanViet && <span className="chip chip-yellow">汉越 {v.hanViet}</span>}
          {v.example && <button type="button" className="vocab-example" onClick={() => { if (v.example) void speak(v.example.vi); }}><span className="vi">{v.example.vi}</span><span>{v.example.zh}</span><Icon name="sound" size={17} /></button>}
          {v.tags && <div className="vocab-tags">{v.tags.map((t) => <span key={t}><i style={{ background: TAG_COLOR[t] }} />{TAG_LABEL[t]}</span>)}</div>}
        </div>
      )}
      <button type="button" className="vocab-expand" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} aria-label={`${expanded ? '收起' : '展开'} ${v.vi}`}><Icon name={expanded ? 'close' : 'more'} size={19} /></button>
    </article>
  );
}

export default function VocabularyPage() {
  const [query, setQuery] = useState('');
  const [activeTags, setActiveTags] = useState<VocabTag[]>([]);
  const [tagsOpen, setTagsOpen] = useState(false);
  const { state } = useProgress();

  const filtered = useMemo(() => VOCAB.filter((v) => {
    const q = query.trim().toLowerCase();
    if (q && !(v.vi.toLowerCase().includes(q) || v.zh.includes(q) || (v.hanViet ?? '').includes(q))) return false;
    return activeTags.length === 0 || activeTags.every((t) => (v.tags ?? []).includes(t));
  }), [query, activeTags]);
  const dueCount = useMemo(() => Math.min(dueCards(state, VOCAB_IDS).length, 20), [state]);

  return (
    <div className="container vocabulary-page">
      <header className="page-intro"><div><span className="eyebrow"><span className="eyebrow-line" /> TỪ VỰNG</span><h1>词汇</h1></div><Link to="/review" className={`review-ticket${dueCount > 0 ? ' has-due' : ''}`}><Icon name="review" /><strong>{dueCount}</strong><span>复习</span></Link></header>
      <output className="sr-only" aria-live="polite">共 {filtered.length} 个词条</output>
      <div className="vocab-toolbar">
        <label className="search-field"><Icon name="search" size={20} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm kiếm / 搜索…" aria-label="搜索越南语、中文或汉越词" />{query && <button type="button" className="icon-btn" onClick={() => setQuery('')} aria-label="清除搜索"><Icon name="close" size={16} /></button>}</label>
        <button type="button" className={`filter-button${tagsOpen || activeTags.length > 0 ? ' active' : ''}`} aria-expanded={tagsOpen} onClick={() => setTagsOpen((v) => !v)}><Icon name="filter" size={19} /><span className="sr-only">筛选</span>{activeTags.length > 0 && <span>{activeTags.length}</span>}</button>
      </div>
      {tagsOpen && <div className="flex gap8 wrap mb16 anim-pop">{ALL_TAGS.map((t) => <button key={t} type="button" className={`tag-chip${activeTags.includes(t) ? ' tag-chip-on' : ''}`} onClick={() => setActiveTags((previous) => previous.includes(t) ? previous.filter((x) => x !== t) : [...previous, t])} aria-pressed={activeTags.includes(t)}><i className="tag-dot" style={{ background: TAG_COLOR[t] }} />{TAG_LABEL[t]}</button>)}</div>}
      {filtered.length === 0 ? <div className="empty-state"><Icon name="search" size={32} /><strong>没有找到</strong><button type="button" className="btn" onClick={() => { setQuery(''); setActiveTags([]); }}>重新看看</button></div> : <div className="vocab-grid stagger">{filtered.map((v) => <VocabCard key={v.id} v={v} />)}</div>}
    </div>
  );
}
