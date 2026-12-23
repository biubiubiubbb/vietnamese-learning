import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api, UnauthorizedError } from './api';
import { Icon, IconButton, type IconName } from './ui';

const NAV: ReadonlyArray<{ to: string; label: string; end?: boolean; icon: IconName }> = [
  { to: '/admin', label: '总览', end: true, icon: 'overview' },
  { to: '/admin/customers', label: '客户管理', icon: 'customers' },
  { to: '/admin/units', label: '课程结构', icon: 'units' },
  { to: '/admin/vocab', label: '词汇', icon: 'book' },
  { to: '/admin/sentences', label: '句子', icon: 'sentences' },
  { to: '/admin/pronunciation', label: '发音中心', icon: 'tone' },
  { to: '/admin/audio', label: '音频', icon: 'headphones' },
  { to: '/admin/config', label: '配置', icon: 'sliders' },
  { to: '/admin/trash', label: '回收站', icon: 'trash' },
];

export default function AdminLayout() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('admin.sideCollapsed') === '1');
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 860px)').matches);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 860px)');
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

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
      <aside className={`admin-side${collapsed ? ' collapsed' : ''}`} inert={mobile && !menuOpen ? true : undefined}>
        <div className="admin-brand">
          <span className="admin-brand-mark">越</span>
          <span className="admin-brand-text"><strong>越语学堂</strong><small>HÀ NỘI · STUDIO</small></span>
          <IconButton buttonRef={closeButtonRef} icon="close" label="关闭导航" className="admin-side-close" onClick={() => setMenuOpen(false)} />
        </div>
        <nav className="admin-nav" aria-label="后台导航">
          <div className="admin-nav-group">
            <span className="admin-nav-group-label">学习管理</span>
            {NAV.slice(0, 1).map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} title={collapsed ? item.label : undefined} onClick={() => setMenuOpen(false)}>
                <span className="admin-nav-icon"><Icon name={item.icon} /></span>
                <span className="admin-nav-label">{item.label}</span>
                <span className="admin-nav-indicator" aria-hidden="true" />
              </NavLink>
            ))}
          </div>
          <div className="admin-nav-group admin-nav-content">
            <span className="admin-nav-group-label">学习内容</span>
            {NAV.slice(1, 6).map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} title={collapsed ? item.label : undefined} onClick={() => setMenuOpen(false)}>
                <span className="admin-nav-icon"><Icon name={item.icon} /></span>
                <span className="admin-nav-label">{item.label}</span>
                <span className="admin-nav-indicator" aria-hidden="true" />
              </NavLink>
            ))}
          </div>
          <div className="admin-nav-group">
            <span className="admin-nav-group-label">发音与音频</span>
            {NAV.slice(6, 8).map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} title={collapsed ? item.label : undefined} onClick={() => setMenuOpen(false)}>
                <span className="admin-nav-icon"><Icon name={item.icon} /></span>
                <span className="admin-nav-label">{item.label}</span>
                <span className="admin-nav-indicator" aria-hidden="true" />
              </NavLink>
            ))}
          </div>
          <div className="admin-nav-group admin-nav-system">
            <span className="admin-nav-group-label">系统</span>
            {NAV.slice(8).map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} title={collapsed ? item.label : undefined} onClick={() => setMenuOpen(false)}>
                <span className="admin-nav-icon"><Icon name={item.icon} /></span>
                <span className="admin-nav-label">{item.label}</span>
                <span className="admin-nav-indicator" aria-hidden="true" />
              </NavLink>
            ))}
          </div>
        </nav>
        <div className="admin-side-bottom">
          <div className="admin-tone-card" aria-hidden="true">
            <div className="admin-tone-card-head"><span>六声调</span><span>1—6</span></div>
            <svg viewBox="0 0 190 68" fill="none">
              <path d="M10 12v50h170" className="admin-tone-grid" />
              <path d="M20 47h24M54 47l13-28M82 20v27M96 20l13 27M122 47V20M136 47l13-27 17 27" className="admin-tone-path" />
              <circle cx="162" cy="47" r="4" />
            </svg>
            <span className="admin-tone-card-caption">越南语 · 北部音</span>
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
        <IconButton buttonRef={menuButtonRef} icon="menu" label="打开导航" className="admin-menu-toggle" onClick={() => setMenuOpen(true)} />
        <Outlet />
      </main>
    </div>
  );
}
