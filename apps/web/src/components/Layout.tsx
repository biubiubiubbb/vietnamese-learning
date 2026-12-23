import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useProgress } from './ProgressContext';
import { useAuth } from './AuthContext';
import { dueCards } from '../lib/progress';
import { VOCAB_IDS } from '../content/vocab';
import VoiceToggle from './VoiceToggle';
import TranslateWidget from './TranslateWidget';
import Icon, { type IconName } from './Icons';
import Popover from './Popover';

const TABS: Array<{ to: string; label: string; icon: IconName; end?: boolean }> = [
  { to: '/', label: '首页', icon: 'home', end: true },
  { to: '/learn', label: '课程', icon: 'map' },
  { to: '/pronunciation', label: '发音', icon: 'sound' },
  { to: '/vocabulary', label: '词汇', icon: 'book' },
  { to: '/practice', label: '练习', icon: 'practice' },
  { to: '/review', label: '复习', icon: 'review' },
  { to: '/progress', label: '进度', icon: 'chart' },
];
const PRIMARY = TABS.slice(0, 5);

export default function Layout() {
  const { user, logout, notice, setNotice } = useAuth();
  const { state } = useProgress();
  const due = Math.min(dueCards(state, VOCAB_IDS).length, 20);
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [translateOpen, setTranslateOpen] = useState(false);
  const translateTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const current = `${location.pathname}${location.search}`;
  const next = location.pathname === '/login' || location.pathname === '/register' ? '/' : current;
  const focusMode = /^\/(practice|review|lesson\/[^/]+\/practice)/.test(location.pathname);
  const accountMode = location.pathname === '/login' || location.pathname === '/register';

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/', { replace: true });
  };

  if (accountMode) {
    return <main className="site-main account-main"><Outlet /></main>;
  }

  return (
    <div className={`site-shell${focusMode ? ' is-focus-mode' : ''}`}>
      <div className="paper-atmosphere" aria-hidden="true" />
      <header className={`topbar${scrolled ? ' is-scrolled' : ''}`}>
        <div className="topbar-inner">
          <Link to="/" className="logo" aria-label="越语学堂首页">
            <span className="logo-mark" aria-hidden="true"><span className="vi">ắ</span></span>
            <span className="logo-type">
              <span className="logo-text">越语学堂</span>
              <span className="logo-sub vi">Học tiếng Việt</span>
            </span>
          </Link>
          <nav className="nav-tabs" aria-label="主导航">
            {TABS.map((tab) => (
              <NavLink key={tab.to} to={tab.to} end={tab.end} className={({ isActive }) => `nav-tab${isActive ? ' active' : ''}`}>
                <Icon name={tab.icon} size={17} />
                <span>{tab.label}</span>
                {tab.to === '/review' && due > 0 && <span className="nav-dot" aria-label={`${due} 个待复习`} />}
              </NavLink>
            ))}
          </nav>
          <div className="topbar-actions">
            <button type="button" className="icon-btn translate-trigger" aria-label="打开中越翻译" aria-expanded={translateOpen} aria-controls="translate-panel" onClick={(event) => { if (!translateOpen) translateTriggerRef.current = event.currentTarget; setTranslateOpen((value) => !value); }}>
              <Icon name="book" size={20} />
            </button>
            <button type="button" className="icon-btn settings-trigger" aria-label="朗读设置" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)}>
              <Icon name="volume" size={21} />
            </button>
            {user ? (
              <Link to="/progress" className="user-avatar" aria-label={`${user.username}的学习进度`} title={user.username}>
                {user.username.slice(0, 1).toUpperCase()}
              </Link>
            ) : (
              <Link to={`/login?next=${encodeURIComponent(next)}`} className="login-link">登录</Link>
            )}
            {!user && <Link to={`/register?next=${encodeURIComponent(next)}`} className="btn btn-sm btn-primary register-link">开始学习 <Icon name="arrow" size={16} /></Link>}
          </div>
        </div>
        <Popover open={menuOpen} onClose={() => setMenuOpen(false)} label="学习设置" className="settings-popover">
          <div className="popover-heading"><Icon name="volume" /><strong>朗读音色</strong></div>
          <VoiceToggle />
          <div className="popover-divider" />
          {TABS.slice(5).map((tab) => (
            <NavLink key={tab.to} to={tab.to} onClick={() => setMenuOpen(false)} className={({ isActive }) => `menu-link${isActive ? ' active' : ''}`}>
              <Icon name={tab.icon} /><span>{tab.label}</span>
              {tab.to === '/review' && due > 0 && <span className="menu-count">{due}</span>}
            </NavLink>
          ))}
          {user ? (
            <button type="button" className="menu-link" onClick={() => { void handleLogout(); }}><Icon name="user" /><span>退出 {user.username}</span></button>
          ) : (
            <Link to={`/register?next=${encodeURIComponent(next)}`} className="menu-link"><Icon name="spark" /><span>创建学习手账</span></Link>
          )}
        </Popover>
      </header>

      {notice && (
        <div className="container notice-wrap">
          <div className="notice-bar" role="status">
            <Icon name="spark" size={19} />
            <span>{notice}</span>
            {!user && <Link to={`/login?next=${encodeURIComponent(next)}`} className="notice-action">登录 <Icon name="arrow" size={15} /></Link>}
            <button type="button" className="icon-btn" aria-label="关闭通知" onClick={() => setNotice(null)}><Icon name="close" size={17} /></button>
          </div>
        </div>
      )}
      <main className="site-main">
        <div key={location.pathname} className="route-fade"><Outlet /></div>
      </main>
      <footer className="footer">
        <Link to="/" className="footer-brand">越语学堂 <span className="vi">· Hà Nội</span></Link>
        <nav aria-label="页脚导航">
          <Link to="/learn">课程</Link><Link to="/pronunciation">发音</Link><Link to="/vocabulary">词汇</Link>
        </nav>
      </footer>

      <nav className="mobile-nav" aria-label="手机主导航">
        {PRIMARY.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.end} className={({ isActive }) => `mobile-tab${isActive ? ' active' : ''}`}>
            <span className="mobile-tab-icon"><Icon name={tab.icon} size={22} />{tab.to === '/review' && due > 0 && <i />}</span>
            <span>{tab.label}</span>
          </NavLink>
        ))}
        <button type="button" className={`mobile-tab${menuOpen ? ' active' : ''}`} aria-label="更多" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)}>
          <span className="mobile-tab-icon"><Icon name="more" size={22} />{(due > 0 || !user) && <i />}</span>
          <span>更多</span>
        </button>
      </nav>
      <TranslateWidget open={translateOpen} setOpen={setTranslateOpen} triggerRef={translateTriggerRef} />
    </div>
  );
}
