import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { checkAnswer, stripTones } from '@viet/shared/quiz';
import type { Sentence, VocabItem } from '../content/types';
import { isEmptyContent } from '../lib/liveContent';
import { useLiveContent } from '../lib/useLiveContent';
import { speak } from '../lib/speech';
import Icon from '../components/Icons';

type Mode = 'listen-word' | 'listen-sentence' | 'dictation' | 'untoned' | 'translate';

const MODES: Array<{ key: Mode; label: string; group: '听力' | '拼写' }> = [
  { key: 'listen-word', label: '听词选义', group: '听力' },
  { key: 'listen-sentence', label: '听句选中文', group: '听力' },
  { key: 'dictation', label: '听写句子', group: '听力' },
  { key: 'untoned', label: '补全声调', group: '拼写' },
  { key: 'translate', label: '中译越', group: '拼写' },
];

type Question =
  | {
      kind: 'choice';
      audio: string;
      prompt: string;
      options: string[];
      answer: number;
    }
  | {
      kind: 'input';
      audio?: string;
      prompt: string;
      display?: string;
      sub?: string;
      answer: string;
      hint?: string;
      check: 'exact' | 'toneless';
    };

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sample<T>(items: T[], n: number): T[] {
  return shuffle(items).slice(0, n);
}

function buildChoiceQuestions(mode: Mode, vocab: VocabItem[], sentences: Sentence[]): Question[] {
  const isSentence = mode === 'listen-sentence';
  const pool = isSentence
    ? sentences.map((s) => ({ audio: s.vi, answer: s.zh }))
    : vocab.map((v) => ({ audio: v.vi, answer: v.zh }));
  return sample(pool, 10).map((item) => {
    const distractors = sample(pool.filter((x) => x.answer !== item.answer), 3).map((x) => x.answer);
    const options = shuffle([item.answer, ...distractors]);
    return {
      kind: 'choice',
      audio: item.audio,
      prompt: isSentence ? '听句子，选出中文意思' : '听读音，选出中文释义',
      options,
      answer: options.indexOf(item.answer),
    };
  });
}

function buildQuestions(mode: Mode, vocab: VocabItem[], sentences: Sentence[]): Question[] {
  if (mode === 'listen-word' || mode === 'listen-sentence') return buildChoiceQuestions(mode, vocab, sentences);

  if (mode === 'dictation') {
    return sample(sentences, 5).map((s) => ({
      kind: 'input',
      audio: s.vi,
      prompt: '听写句子：把听到的越南语写下来',
      answer: s.vi,
      hint: s.zh,
      check: 'exact' as const,
    }));
  }

  if (mode === 'untoned') {
    return sample(vocab, 10).map((v) => ({
      kind: 'input',
      prompt: '补全声调：把下面这串字母写回带声调的越南语',
      display: stripTones(v.vi),
      sub: `意思：${v.zh}`,
      answer: v.vi,
      check: 'toneless' as const,
    }));
  }

  return sample(vocab, 10).map((v) => ({
    kind: 'input',
    prompt: '看中文，写出越南语',
    display: v.zh,
    answer: v.vi,
    check: 'exact' as const,
  }));
}

function PlayButton({ text, primary = false }: { text: string; primary?: boolean }) {
  return (
    <button
      type="button"
      className={`practice-listen${primary ? ' is-primary' : ''}`}
      aria-label={`播放：${text}`}
      onClick={() => { void speak(text, 0.78); }}
    >
      <Icon name="headphones" size={primary ? 36 : 24} />
      <span>{primary ? '听一听' : '播放'}</span>
      <span className="listen-wave" aria-hidden="true"><i /><i /><i /></span>
    </button>
  );
}

function Runner({
  mode,
  vocab,
  sentences,
  onRestart,
}: {
  mode: Mode;
  vocab: VocabItem[];
  sentences: Sentence[];
  onRestart: () => void;
}) {
  const questions = useMemo(() => buildQuestions(mode, vocab, sentences), [mode, vocab, sentences]);
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [score, setScore] = useState(0);
  const [showHint, setShowHint] = useState(false);

  if (questions.length === 0) {
    return (
      <div className="card empty-state">
        <Icon name="book" size={32} />
        <strong>暂无题目</strong>
        <Link to="/learn" className="btn">去课程看看 <Icon name="arrow" /></Link>
      </div>
    );
  }

  if (idx >= questions.length) {
    return (
      <div className="card anim-pop practice-result">
        <div className="result-score">{score}<span> / {questions.length}</span></div>
        <div className="result-title">本组得分 {score} / {questions.length}</div>
        <div className="result-marks" aria-label={`答对 ${score} 题，共 ${questions.length} 题`}>
          {questions.map((_, index) => <i key={index} className={index < score ? 'is-correct' : ''} />)}
        </div>
        <div className="flex gap12" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={onRestart}><Icon name="repeat" /> 再来一组</button>
          <Link to="/review" className="btn">去复习 <Icon name="arrow" /></Link>
        </div>
      </div>
    );
  }

  const q = questions[idx];
  const isLast = idx === questions.length - 1;

  const submit = () => {
    if (submitted) return;
    if (q.kind === 'choice') {
      if (selected === null) return;
      if (selected === q.answer) setScore((s) => s + 1);
      setSubmitted(true);
      return;
    }
    if (!value.trim()) return;
    const ok = checkAnswer(value, q.answer, q.check);
    if (ok) setScore((s) => s + 1);
    setSubmitted(true);
    setFeedback(ok);
  };

  const choose = (index: number) => {
    if (submitted || q.kind !== 'choice') return;
    setSelected(index);
    const correct = index === q.answer;
    if (correct) setScore((s) => s + 1);
    setFeedback(correct);
    setSubmitted(true);
  };

  const next = () => {
    setIdx((i) => i + 1);
    setSelected(null);
    setValue('');
    setSubmitted(false);
    setFeedback(false);
    setShowHint(false);
  };

  const answerOk = submitted && feedback;

  return (
    <div className="card practice-runner">
      <div className="practice-progress">
        <span className="chip">第 {idx + 1} / {questions.length} 题</span>
        <div className="question-dots" aria-label={`第 ${idx + 1} 题，共 ${questions.length} 题`}>
          {questions.map((_, index) => <i key={index} className={index < idx ? 'is-done' : index === idx ? 'is-current' : ''} />)}
        </div>
        <span className="practice-score" aria-label={`${score} 分`}><Icon name="spark" size={16} />{score}</span>
      </div>

      <div className="practice-prompt"><span className="sr-only">{q.prompt}</span>{q.kind === 'choice' ? '是哪个意思？' : q.kind === 'input' && q.audio ? '你听到了什么？' : mode === 'untoned' ? '把它写回越南语' : '越南语怎么说？'}</div>

      {q.kind === 'choice' ? (
        <>
          <div style={{ textAlign: 'center', padding: '12px 0 20px' }}>
            <PlayButton text={q.audio} primary />
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {q.options.map((opt, i) => {
              const status = submitted && i === q.answer ? 'is-correct' : submitted && i === selected ? 'is-wrong' : '';
              return (
                <button
                  key={i}
                  type="button"
                  className={`btn practice-option ${status}`}
                  disabled={submitted}
                  onClick={() => choose(i)}
                >
                  <span>{opt}</span>
                  {submitted && i === q.answer && <Icon name="check" size={20} />}
                  {submitted && i === selected && i !== q.answer && <Icon name="close" size={20} />}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          {q.display && (
            <div
              className={mode === 'translate' ? '' : 'vi'}
              style={{ fontSize: 26, fontWeight: 800, textAlign: 'center', padding: '10px 0' }}
            >
              {q.display}
            </div>
          )}
          {q.sub && <div className="muted" style={{ textAlign: 'center', fontSize: 14 }}>{q.sub}</div>}
          {q.audio && (
            <div style={{ textAlign: 'center', padding: '12px 0' }}>
              <PlayButton text={q.audio} primary />
            </div>
          )}
          <div className="flex gap12 wrap mb12">
            <input
              value={value}
              disabled={submitted}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { if (!submitted) submit(); else next(); } }}
              placeholder="输入越南语…"
              aria-label="输入越南语答案"
              className="practice-answer-input"
            />
            {q.hint && !submitted && (
              <button type="button" className="icon-btn hint-button" aria-label="显示提示" onClick={() => setShowHint(true)}><Icon name="spark" size={19} /></button>
            )}
          </div>
          {showHint && q.hint && <p className="muted mb8" style={{ fontSize: 13 }}>提示：{q.hint}</p>}
        </>
      )}

      {submitted && (
        <div className="anim-pop mt16">
          <strong style={{ color: answerOk ? 'var(--ok)' : 'var(--err)' }}>
            {answerOk ? '✓ 答对了' : '✗ 再听一遍试试'}
          </strong>
          {!answerOk && (
            <p className="muted mt8" style={{ fontSize: 14 }}>
              正确答案：<span className="vi" style={{ fontWeight: 700 }}>{q.kind === 'choice' ? q.options[q.answer] : q.answer}</span>
              {q.kind === 'input' && q.answer && <button type="button" className="icon-btn" aria-label={`播放正确答案：${q.answer}`} onClick={() => { void speak(q.answer); }}><Icon name="sound" size={18} /></button>}
            </p>
          )}
        </div>
      )}

      <div className="flex gap12 mt16">
        {!submitted && q.kind === 'input' ? (
          <button
            className="btn btn-primary"
            disabled={!value.trim()}
            onClick={submit}
          >
            提交 <Icon name="arrow" size={17} />
          </button>
        ) : submitted ? (
          <button className="btn btn-primary" onClick={next}>
            {isLast ? '看结果 →' : '下一题 →'}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default function PracticePage() {
  const [params] = useSearchParams();
  const paramMode = params.get('mode');
  const initialMode = MODES.find((m) => m.key === paramMode)?.key ?? 'listen-word';
  const [mode, setMode] = useState<Mode>(initialMode);
  const [round, setRound] = useState(0);
  const { status, content, error, reload } = useLiveContent();

  return (
    <div className="container practice-page">
      <div className="page-intro">
        <div><span className="eyebrow">LUYỆN TẬP</span><h1>练习</h1></div>
      </div>

      <div className="practice-modes" role="group" aria-label="题型">
        {MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            className={`tag-chip${mode === m.key ? ' tag-chip-on' : ''}`}
            aria-pressed={mode === m.key}
            onClick={() => setMode(m.key)}
          >
            {m.label}
          </button>
        ))}
      </div>

      {status === 'loading' && (
        <div className="card" style={{ textAlign: 'center', padding: 40, maxWidth: 560, margin: '0 auto' }}>
          <p className="muted">正在加载练习题…</p>
        </div>
      )}
      {status === 'error' && (
        <div className="card" style={{ textAlign: 'center', padding: 40, maxWidth: 560, margin: '0 auto' }}>
          <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 6 }}>练习题加载失败</div>
          <p className="muted mb16">{error ?? '内容接口不可用'}</p>
          <button type="button" className="btn btn-primary" onClick={reload}>重试</button>
        </div>
      )}
      {status === 'ready' && content && isEmptyContent(content) && (
        <div className="card" style={{ textAlign: 'center', padding: 40, maxWidth: 560, margin: '0 auto' }}>
          <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 6 }}>题库还是空的</div>
          <p className="muted">后台还没有词条或句子，先去中后台添加内容再来练习。</p>
        </div>
      )}
      {status === 'ready' && content && !isEmptyContent(content) && (
        <Runner key={`${mode}-${round}`} mode={mode} vocab={content.vocab} sentences={content.sentences} onRestart={() => setRound((r) => r + 1)} />
      )}
    </div>
  );
}
