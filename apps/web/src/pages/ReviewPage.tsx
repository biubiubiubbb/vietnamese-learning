import { useState } from 'react';
import { Link } from 'react-router-dom';
import { VOCAB_IDS, vocabById } from '../content/vocab';
import { SENTENCES, SENTENCE_IDS } from '../content/sentences';
import type { VocabItem } from '../content/types';
import { useProgress } from '../components/ProgressContext';
import { dueCards, dueSentences } from '../lib/progress';
import Icon from '../components/Icons';
import Popover from '../components/Popover';
import { speak, stopSpeaking } from '../lib/speech';
import { SentenceReview } from '../components/SentenceSection';

function ReviewEmpty({ icon = 'check', title, children, onDone }: { icon?: 'check' | 'book'; title: string; children: string; onDone?: () => void }) {
  return (
    <div className="card review-empty anim-pop">
      <span className="review-complete-icon"><Icon name={icon} size={30} /></span>
      <h2>{title}</h2>
      <span className="muted">{children}</span>
      <div className="flex gap12 mt16 wrap" style={{ justifyContent: 'center' }}>
        <Link to="/vocabulary" className="btn">看看词汇 <Icon name="arrow" /></Link>
        {onDone && <button className="btn btn-primary" onClick={onDone}>复习句子 <Icon name="arrow" /></button>}
      </div>
    </div>
  );
}

function WordReview({ deck, onDone }: { deck: VocabItem[]; onDone: () => void }) {
  const { grade } = useProgress();
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [correct, setCorrect] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const peekWord = deck.find((word) => word.id === openId);

  if (deck.length === 0) {
    return <ReviewEmpty title="词条复习完了" onDone={onDone}>Hôm nay đã xong.</ReviewEmpty>;
  }

  if (idx >= deck.length) {
    return <ReviewEmpty title={`本轮答对 ${correct} / ${deck.length}`} onDone={onDone}>Ôn lại một lần nữa nhé.</ReviewEmpty>;
  }

  const v = deck[idx];
  const play = async () => {
    if (playing) {
      stopSpeaking();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    await speak(v.vi);
    setPlaying(false);
  };
  const handleGrade = (g: 'again' | 'good') => {
    grade(v.id, g);
    if (g === 'good') setCorrect((n) => n + 1);
    stopSpeaking();
    setPlaying(false);
    setFlipped(false);
    setIdx((n) => n + 1);
  };

  return (
    <div className="review-focus">
      <div className="flex spread mb16">
        <span className="chip">词条 {idx + 1} / {deck.length}</span>
        <button type="button" className="icon-btn" aria-label="查看中文释义" onClick={() => setOpenId(v.id)}><Icon name="eye" size={20} /></button>
      </div>
      <div className="review-flashcard" style={{ textAlign: 'center' }}>
        <button type="button" className="review-word" onClick={() => { void play(); }} aria-label={`播放：${v.vi}`}>
          <span className="vi">{v.vi}</span>
          <span className={`review-sound${playing ? ' is-playing' : ''}`}><Icon name={playing ? 'pause' : 'sound'} size={22} /></span>
        </button>
        {flipped ? (
          <div className="anim-pop review-answer">
            <strong>{v.zh}</strong>
            {v.hanViet && <span className="chip chip-yellow">汉越 {v.hanViet}</span>}
            {v.example && <button type="button" className="review-example" onClick={() => { void speak(v.example?.vi ?? ''); }}><span className="vi">{v.example.vi}</span><span>{v.example.zh}</span><Icon name="sound" size={16} /></button>}
          </div>
        ) : (
          <button type="button" className="review-reveal" onClick={() => setFlipped(true)} aria-label="显示答案">
            <span className="review-reveal-line" /><span className="review-reveal-line" /><span className="review-reveal-line short" />
            <Icon name="eye" size={22} />
          </button>
        )}
      </div>
      <div className="review-actions">
        {flipped && <button className="btn btn-review btn-review-show" onClick={() => setFlipped(false)} aria-label="隐藏答案"><Icon name="eye-off" /> 再想想</button>}
        <button className="btn btn-review btn-review-miss" onClick={() => handleGrade('again')}><Icon name="repeat" /> 忘了</button>
        <button className="btn btn-review btn-review-ok" onClick={() => handleGrade('good')}><Icon name="check" /> 记住了</button>
      </div>
      <Popover open={Boolean(peekWord)} onClose={() => setOpenId(null)} label="查看中文释义" className="pair-popover">
        {peekWord && <div className="peek-word"><span className="vi">{peekWord.vi}</span><strong>{peekWord.zh}</strong><button type="button" className="btn" onClick={() => { void speak(peekWord.vi); }}><Icon name="sound" /> 听发音</button></div>}
      </Popover>
    </div>
  );
}

export default function ReviewPage() {
  const { state } = useProgress();
  const [stage, setStage] = useState<'words' | 'sentences'>('words');
  const dueWordIds = dueCards(state, VOCAB_IDS);
  const [wordDeck] = useState<VocabItem[]>(() => dueWordIds.slice(0, 20).map((id) => vocabById.get(id)).filter((v): v is VocabItem => Boolean(v)));
  const dueWord = Math.min(dueWordIds.length, 20);
  const dueSentence = Math.min(dueSentences(state, SENTENCE_IDS).length, 20);

  return (
    <div className="container review-page">
      <div className="flex spread wrap gap12 mb24">
        <h1>复习</h1>
        <div className="review-stages" role="group" aria-label="复习内容">
          <button type="button" className={`tag-chip${stage === 'words' ? ' tag-chip-on' : ''}`} onClick={() => setStage('words')} aria-pressed={stage === 'words'}><Icon name="book" size={17} /> 词条 <strong>{dueWord}</strong></button>
          <button type="button" className={`tag-chip${stage === 'sentences' ? ' tag-chip-on' : ''}`} onClick={() => setStage('sentences')} aria-pressed={stage === 'sentences'}><Icon name="sound" size={17} /> 句子 <strong>{dueSentence}</strong></button>
        </div>
      </div>
      {stage === 'words' ? <WordReview deck={wordDeck} onDone={() => setStage('sentences')} /> : (
        <>
          <SentenceReview key="review-sentences" sentences={SENTENCES} scope="all" />
          <div className="flex gap12 mt16" style={{ justifyContent: 'center' }}>
            <button className="btn btn-sm" onClick={() => setStage('words')}><Icon name="back" /> 词条</button>
            <Link to="/progress" className="btn btn-sm"><Icon name="chart" /> 学习进度</Link>
          </div>
        </>
      )}
    </div>
  );
}
