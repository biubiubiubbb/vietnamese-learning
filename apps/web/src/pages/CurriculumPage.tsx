import { Link } from 'react-router-dom';
import { UNITS, lessonById, unitProgress } from '../content/curriculum';
import { useProgress } from '../components/ProgressContext';
import ProgressBar from '../components/ProgressBar';
import AdventureMap from '../components/AdventureMap';
import Icon from '../components/Icons';

export default function CurriculumPage() {
  const { state } = useProgress();

  return (
    <div className="container curriculum-page">
      <header className="page-intro">
        <div><span className="eyebrow">HÀNH TRÌNH</span><h1>课程地图</h1></div>
        <span className="chip curriculum-total">{UNITS.reduce((total, unit) => total + unit.lessonIds.length, 0)} 课</span>
      </header>

      <AdventureMap />

      <div className="section-heading-row mt24"><h2>单元详情</h2><Icon name="map" size={25} /></div>
      <div className="curriculum-unit-grid">
        {UNITS.map((u) => {
          const { done, total } = unitProgress(u, state.completedLessons);
          const pct = total ? (done / total) * 100 : 0;
          const firstTodo = u.lessonIds.find((id) => !state.completedLessons.includes(id)) ?? u.lessonIds[0];
          return (
            <Link key={u.id} to={`/unit/${u.id}`} className="card curriculum-unit">
              <div className="flex spread mb8">
                <span className={`badge-num ${done === total ? 'done' : 'idle'}`} style={{ fontSize: 13, minWidth: 30, height: 30 }}>
                  {done === total ? <Icon name="check" size={17} /> : String(u.order).padStart(2, '0')}
                </span>
                <span className="chip chip-sky">{u.level}</span>
              </div>
              <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 4 }}>{u.title}</div>
              <div className="muted curriculum-unit-subtitle">{u.subtitle}</div>
              <ProgressBar value={pct} height={8} />
              <div className="curriculum-unit-footer"><span>{done}/{total} 课</span><span>{lessonById.get(firstTodo)?.title}<Icon name="arrow" size={16} /></span></div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
