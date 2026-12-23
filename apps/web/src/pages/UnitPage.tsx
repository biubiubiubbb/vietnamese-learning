import { Link, Navigate, useParams } from 'react-router-dom';
import type { CSSProperties } from 'react';
import { UNITS, lessonById, unitById, unitProgress } from '../content/curriculum';
import { useProgress } from '../components/ProgressContext';
import ProgressBar from '../components/ProgressBar';
import Icon from '../components/Icons';

export default function UnitPage() {
  const { unitId } = useParams<{ unitId: string }>();
  const { state } = useProgress();
  const unit = unitId ? unitById.get(unitId) : undefined;

  if (!unit) return <Navigate to="/learn" replace />;

  const lessons = unit.lessonIds.map((id) => lessonById.get(id)).filter((l) => Boolean(l));
  const { done, total } = unitProgress(unit, state.completedLessons);
  const pct = total ? (done / total) * 100 : 0;
  const firstTodo = lessons.find((l) => l && !state.completedLessons.includes(l.id));
  const unitIndex = UNITS.findIndex((u) => u.id === unit.id);
  const prevUnit = unitIndex > 0 ? UNITS[unitIndex - 1] : null;
  const nextUnit = unitIndex >= 0 && unitIndex < UNITS.length - 1 ? UNITS[unitIndex + 1] : null;

  return (
    <div className="container unit-page">
      <div className="mb16"><Link to="/learn" className="text-link"><Icon name="back" size={17} /> 课程地图</Link></div>
      <header className="unit-header">
        <div><span className="eyebrow">{unit.level} · 单元{String(unit.order).padStart(2, '0')}</span><h1>{unit.title}</h1><p className="muted">{unit.subtitle}</p></div>
        <div className="unit-ring" style={{ '--unit-progress': pct } as CSSProperties}><strong>{done}<small> / {total}</small></strong></div>
      </header>
      <div className="unit-page-progress"><ProgressBar value={pct} height={8} /></div>

      {total === 0 ? (
        <div className="card empty-state"><Icon name="book" size={32} /><strong>课程正在准备中</strong><Link to="/learn" className="btn btn-primary">返回课程地图 <Icon name="arrow" /></Link></div>
      ) : (
        <>
          {firstTodo && (
            <Link to={`/lesson/${firstTodo.id}`} className="card unit-continue">
              <span className="unit-continue-icon"><Icon name="play" size={26} /></span>
              <span><strong>{firstTodo.title}</strong><span>第 {firstTodo.order} 课</span></span>
              <Icon name="arrow" size={25} />
            </Link>
          )}
          <div className="section-heading-row"><h2>课程</h2><span className="chip">{total}</span></div>
          <div className="unit-lesson-list">
            {lessons.map((l) => {
              if (!l) return null;
              const isDone = state.completedLessons.includes(l.id);
              const isRecommend = firstTodo?.id === l.id;
              return (
                <Link key={l.id} to={`/lesson/${l.id}`} className={`card unit-lesson${isRecommend ? ' is-current' : ''}`}>
                  <span className={`badge-num ${isDone ? 'done' : ''}`}>{isDone ? <Icon name="check" size={18} /> : String(l.order).padStart(2, '0')}</span>
                  <span className="unit-lesson-copy"><strong>{l.title}</strong><span>{l.vocabIds.length} 词 · {l.exercises.length} 练</span></span>
                  <Icon name="arrow" size={20} />
                </Link>
              );
            })}
          </div>
          <div className="flex spread mt24">
            {prevUnit ? <Link to={`/unit/${prevUnit.id}`} className="btn btn-sm"><Icon name="back" size={17} /> {prevUnit.title}</Link> : <span />}
            {nextUnit ? <Link to={`/unit/${nextUnit.id}`} className="btn btn-sm">{nextUnit.title} <Icon name="arrow" size={17} /></Link> : <span />}
          </div>
        </>
      )}
    </div>
  );
}
