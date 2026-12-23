import { Link } from 'react-router-dom';
import { UNITS, LESSONS, unitProgress, lessonById } from '../content/curriculum';
import { VOCAB_IDS } from '../content/vocab';
import { useAuth } from '../components/AuthContext';
import { useProgress } from '../components/ProgressContext';
import { dueCards } from '../lib/progress';
import { getGreeting, getHomeView } from '../lib/homeView';
import ProgressBar from '../components/ProgressBar';
import HanoiIllustration from '../components/HanoiIllustration';
import ToneInstrument from '../components/ToneInstrument';
import Icon from '../components/Icons';

export default function HomePage() {
  const { user } = useAuth();
  const { state } = useProgress();
  const view = getHomeView(state, user, LESSONS.map((lesson) => lesson.id));
  const greeting = getGreeting(new Date().getHours());
  const due = Math.min(dueCards(state, VOCAB_IDS).length, 20);
  if (!view.nextLessonId) {
    return <div className="container home-page"><div className="empty-state"><Icon name="book" size={32} /><strong>课程正在准备中</strong><Link to="/pronunciation" className="btn btn-primary">先去试试发音 <Icon name="arrow" /></Link></div></div>;
  }
  const currentLesson = lessonById.get(view.nextLessonId);
  const currentUnit = UNITS.find((u) => u.lessonIds.includes(view.nextLessonId as string));
  const progress = currentUnit ? unitProgress(currentUnit, state.completedLessons) : { done: 0, total: 0 };
  const hasProgress = state.completedLessons.length > 0;
  const target = user ? `/lesson/${view.nextLessonId}` : '/register?next=%2F';

  return (
    <div className="container home-page">
      <section className="home-hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-line" /> HÀ NỘI · 河内音</div>
          <h1>Xin chào<span className="hero-punctuation">!</span></h1>
          <p className="hero-translation">你好，{user ? user.username : '新同学'}。</p>
          <p className="hero-motto">{greeting}，{hasProgress ? '继续你的越南语手账。' : '从第一句越南语开始。'}</p>
          <div className="hero-actions">
            <Link to={target} className="btn btn-primary hero-cta">
              {hasProgress ? '继续学习' : '开始第一课'} <Icon name="arrow" size={20} />
            </Link>
            <Link to="/pronunciation" className="sound-link"><Icon name="sound" size={20} /> 试试发音</Link>
          </div>
          <div className="hero-word"><span className="vi">một</span> 一句 <span className="word-divider" /> <span className="vi">một</span> 一步</div>
        </div>
        <div className="hero-art-wrap">
          <HanoiIllustration />
          <span className="art-stamp" aria-hidden="true">PHỞ<br /><span>河 内</span></span>
        </div>
      </section>

      <section className="learning-dock" aria-label="今日学习">
        {view.mode === 'guest' ? (
          <div className="guest-dock">
            <span className="dock-icon"><Icon name="book" size={28} /></span>
            <span><strong>第一课 · {currentLesson?.title}</strong><span className="vi">Xin chào — 你好</span></span>
            <Link to={target} className="round-arrow" aria-label="开始第一课"><Icon name="arrow" size={23} /></Link>
          </div>
        ) : (
          <div className="learning-dock-grid">
            <Link to={`/lesson/${view.nextLessonId}`} className="next-lesson">
              <span className="dock-icon"><Icon name={view.allDone ? 'check' : 'play'} size={24} /></span>
              <span><span className="dock-kicker">{view.allDone ? '课程已通关' : currentUnit?.title}</span><strong>{view.allDone ? '再听一遍，温故知新' : currentLesson?.title}</strong></span>
              <Icon name="arrow" size={22} />
            </Link>
            <div className="dock-progress">
              <span><strong>{progress.done}<small> / {progress.total}</small></strong><span>已完成</span></span>
              <ProgressBar value={progress.total ? (progress.done / progress.total) * 100 : 0} height={7} />
            </div>
            <Link to="/review" className={`review-ticket${due > 0 ? ' has-due' : ''}`}>
              <Icon name="review" size={25} />
              <span><strong>{due || '✓'}</strong><span>{due ? '待复习' : '已复习'}</span></span>
              <Icon name="arrow" size={18} />
            </Link>
          </div>
        )}
      </section>

      <section className="tone-warmup section" aria-labelledby="warmup-title">
        <div className="tone-warmup-copy">
          <span className="section-number">01 / 听</span>
          <h2 id="warmup-title">同一个音节，<br />六种不同的声音。</h2>
          <Link to="/pronunciation" className="circle-link" aria-label="进入发音训练"><Icon name="arrow" size={22} /></Link>
        </div>
        <div className="card tone-warmup-card">
          <h3 className="sr-only">1 分钟发音热身</h3>
          <ToneInstrument compact />
        </div>
      </section>

      <section className="section journey-section">
        <div className="section-heading-row">
          <div><span className="section-number">02 / 走</span><h2>沿着河内，慢慢学会。</h2></div>
          <Link to="/learn" className="text-link">课程地图 <Icon name="arrow" size={17} /></Link>
        </div>
        <div className="unit-strip stagger">
          {UNITS.map((unit) => {
            const { done, total } = unitProgress(unit, state.completedLessons);
            const current = unit.id === currentUnit?.id;
            const complete = done === total && total > 0;
            return (
              <Link key={unit.id} to={`/unit/${unit.id}`} className={`unit-postcard${current ? ' is-current' : ''}${complete ? ' is-complete' : ''}`}>
                <div className="postcard-top"><span>{String(unit.order).padStart(2, '0')}</span>{complete ? <Icon name="check" /> : <Icon name={current ? 'play' : 'book'} />}</div>
                <h3>{unit.title}</h3>
                <ProgressBar value={total ? (done / total) * 100 : 0} height={5} />
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
