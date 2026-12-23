import { Link } from 'react-router-dom';
import { UNITS, LESSONS, unitProgress } from '../content/curriculum';
import { VOCAB_IDS } from '../content/vocab';
import { useProgress } from '../components/ProgressContext';
import { dueCards, dueSentences } from '../lib/progress';
import { SENTENCE_IDS } from '../content/sentences';
import ProgressBar from '../components/ProgressBar';
import Icon from '../components/Icons';
import Popover from '../components/Popover';
import { useState } from 'react';

export default function ProgressPage() {
  const { state, reset } = useProgress();
  const doneCount = state.completedLessons.length;
  const due = Math.min(dueCards(state, VOCAB_IDS).length, 20);
  const [resetOpen, setResetOpen] = useState(false);
  const dueSentence = Math.min(dueSentences(state, SENTENCE_IDS).length, 20);

  return (
    <div className="container progress-page">
      <h1>学习进度</h1>
      <div className="progress-metrics">
        <div className="card progress-metric"><Icon name="book" size={28} /><strong>{doneCount}<small> / {LESSONS.length}</small></strong><span>完成课次</span></div>
        <Link to="/review" className="card progress-metric"><Icon name="review" size={28} /><strong>{due}</strong><span>待复习词条 <Icon name="arrow" size={15} /></span></Link>
        <Link to="/review" className="card progress-metric"><Icon name="sound" size={28} /><strong>{dueSentence}</strong><span>待复习句子 <Icon name="arrow" size={15} /></span></Link>
      </div>

      <section className="section">
        <div className="section-head"><h2>单元完成度</h2></div>
        <div style={{ display: 'grid', gap: 14 }}>
          {UNITS.map((u) => {
            const { done, total } = unitProgress(u, state.completedLessons);
            const pct = total ? Math.round((done / total) * 100) : 0;
            return (
              <div key={u.id} className="card progress-unit">
                <div className="progress-unit-title">
                  <span className={`badge-num ${done === total ? 'done' : 'idle'}`} style={{ minWidth: 30, height: 30, fontSize: 13 }}>{String(u.order).padStart(2, '0')}</span>
                  <strong>{u.title}</strong><span className="chip">{u.level}</span><span>{done}/{total} 课</span>
                </div>
                <ProgressBar value={pct} height={8} />
              </div>
            );
          })}
        </div>
      </section>

      <details className="progress-reset">
        <summary>重置学习进度</summary>
        <div><button className="btn btn-sm" style={{ background: 'var(--err-bg)', color: 'var(--err)' }} onClick={() => setResetOpen(true)}><Icon name="close" size={17} /> 全部重置</button></div>
      </details>
      <Popover open={resetOpen} onClose={() => setResetOpen(false)} label="确认重置学习进度" className="pair-popover">
        <div style={{ textAlign: 'center' }}><span className="review-complete-icon"><Icon name="repeat" size={27} /></span><h2 style={{ margin: '20px 0' }}>确定要清除全部学习进度吗？</h2><div className="flex gap12" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => setResetOpen(false)}>保留进度</button><button className="btn btn-primary" onClick={() => { reset(); setResetOpen(false); }}>全部重置</button></div></div>
      </Popover>
    </div>
  );
}
