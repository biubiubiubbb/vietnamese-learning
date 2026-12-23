import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import HanoiArt from './HanoiArt';
import { api, UnauthorizedError } from './api';
import { Icon, IconButton } from './ui';

const NAV = [
  { to: '/admin', label: '总览', end: true, icon: 'overview' },
  { to: '/admin/customers', label: '客户管理', icon: 'customers' },
  { to: '/admin/units', label: '课程结构', icon: 'units' },
  { to: '/admin/vocab', label: '词汇', icon: 'vocab' },
  { to: '/admin/sentences', label: '句子', icon: 'sentences' },
  { to: '/admin/pronunciation', label: '发音中心', icon: 'pronunciation' },
  { to: '/admin/audio', label: '音频', icon: 'audio' },
  { to: '/admin/config', label: '配置', icon: 'config' },
  { to: '/admin/trash', label: '回收站', icon: 'trash' },
] as const;

export default function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('admin.sideCollapsed') === '1');
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const current = [...NAV].reverse().find((item) => item.to === '/admin' ? location.pathname === item.to : location.pathname.startsWith(item.to));

  useEffect(() => {
    api.get('/api/auth/me')
      .then(() => setReady(true))
      .catch((e) => {
        if (e instanceof UnauthorizedError) navigate('/admin/login', { replace: true });
        else setError(e.message);
      });
  }, [navigate]);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus({ preventScroll: true }));
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
      if (event.key === 'Tab') {
        const focusable = document.querySelectorAll<HTMLElement>('.admin-side a[href], .admin-side button:not(:disabled)');
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', close);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', close);
      document.body.style.overflow = previous;
      menuButtonRef.current?.focus();
    };
  }, [menuOpen, ready]);

  const logout = async () => {
    await api.post('/api/auth/logout');
    navigate('/admin/login', { replace: true });
  };

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      localStorage.setItem('admin.sideCollapsed', value ? '0' : '1');
      return !value;
    });
  };

  if (!ready) return <div className="admin-loading-screen"><span className="admin-spinner" />{error || '正在验证登录状态…'}</div>;

  return (
    <div className={`admin-shell${collapsed ? ' side-collapsed' : ''}${menuOpen ? ' menu-open' : ''}`}>
      {menuOpen && <button className="admin-side-backdrop" aria-label="关闭导航" onClick={() => setMenuOpen(false)} />}
      <aside className={`admin-side${collapsed ? ' collapsed' : ''}`}>
        <div className="admin-brand">
          <span className="admin-brand-mark">越</span>
          <span className="admin-brand-text"><strong>越语学堂</strong><small>HÀ NỘI · STUDIO</small></span>
          <IconButton buttonRef={closeButtonRef} icon="close" label="关闭导航" className="admin-side-close" onClick={() => setMenuOpen(false)} />
        </div>
        <div className="admin-side-caption">内容工作台</div>
        <nav className="admin-nav" aria-label="后台导航">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={'end' in item && item.end} title={collapsed ? item.label : undefined} onClick={() => setMenuOpen(false)}>
              <span className={`admin-nav-icon nav-${item.icon}`}><NavIcon name={item.icon} /></span>
              <span className="admin-nav-label">{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="admin-side-bottom">
          <div className="admin-side-scene">
            <HanoiArt className="admin-side-art" />
            <span className="admin-side-stamp" aria-hidden="true">HÀ NỘI<br />越南语 · 北部音</span>
          </div>
          <div className="admin-side-foot">
            <button type="button" className="admin-collapse-btn" onClick={toggleCollapsed} aria-label={collapsed ? '展开侧栏' : '收起侧栏'}>
              <Icon name={collapsed ? 'chevron-right' : 'chevron-left'} /><span>收起侧栏</span>
            </button>
            <IconButton icon="logout" label="退出登录" onClick={logout} />
          </div>
        </div>
      </aside>
      <main className="admin-main" inert={menuOpen ? true : undefined}>
        <HanoiArt className="admin-main-scene" />
        <header className="admin-topbar">
          <IconButton buttonRef={menuButtonRef} icon="menu" label="打开导航" className="admin-menu-toggle" onClick={() => setMenuOpen(true)} />
          <span className="admin-topbar-title">{current?.label ?? '内容管理'}</span>
          <span className="admin-topbar-right"><i />内容工作台</span>
        </header>
        <Outlet />
      </main>
    </div>
  );
}

type NavIconName = typeof NAV[number]['icon'];

function NavIcon({ name }: { name: NavIconName }) {
  const icons: Record<NavIconName, ReactNode> = {
    overview: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    customers: <><circle cx="9" cy="8" r="3" /><path d="M3 20c.6-4 2.6-6 6-6s5.4 2 6 6M16 5.5a3 3 0 0 1 0 5.8M18 14c2 .6 3 2.4 3 5" /></>,
    units: <><path d="M12 3 3 7.5l9 4.5 9-4.5zM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5" /></>,
    vocab: <><path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v15c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v15" /></>,
    sentences: <><path d="M4 5h16M4 10h11M4 15h16M4 20h8" /></>,
    pronunciation: <><path d="M3 10v4M8 6v12M13 3v18M18 7v10M22 10v4" /></>,
    audio: <><path d="M9 18V6l11-3v12" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="15" r="3" /></>,
    config: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2.5" /><circle cx="15" cy="17" r="2.5" /></>,
    trash: <><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}
