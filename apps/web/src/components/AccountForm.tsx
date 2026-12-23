import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from './AuthContext';
import HanoiIllustration from './HanoiIllustration';
import ToneInstrument from './ToneInstrument';
import Icon from './Icons';
import { validatePassword, validateUsername } from '../lib/account';

function safeNext(value: string | null) {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

function PasswordField({ value, onChange, confirm = false }: {
  value: string;
  onChange: (value: string) => void;
  confirm?: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-field">
      <label htmlFor={id}>{confirm ? '确认密码' : '密码'}</label>
      <div className="auth-input auth-password">
        <Icon name="check" size={20} />
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="new-password"
          placeholder={confirm ? '再次输入密码' : '至少 8 位字母和数字'}
          enterKeyHint={confirm ? 'go' : 'done'}
          minLength={8}
          maxLength={64}
          required
        />
        <button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} aria-pressed={visible} onClick={() => setVisible((shown) => !shown)}>
          <Icon name={visible ? 'eye-off' : 'eye'} size={21} />
        </button>
      </div>
    </div>
  );
}

/** 登录与注册共用一个入口：切换不丢输入，安全重定向仍由调用方参数控制。 */
export default function AccountForm({ mode }: { mode: 'login' | 'register' }) {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const { login, register } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();
  const isLogin = mode === 'login';
  const otherPath = isLogin ? '/register' : '/login';
  const otherLink = `${otherPath}?next=${encodeURIComponent(next)}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isLogin) {
      const usernameIssue = validateUsername(username);
      const passwordIssue = validatePassword(password);
      if (usernameIssue || passwordIssue) {
        setError(usernameIssue ?? passwordIssue ?? '');
        return;
      }
      if (password.trim() !== confirm.trim()) {
        setError('两次输入的密码不一致');
        return;
      }
    }
    if (!username.trim() || !password.trim()) {
      setError('请输入用户名和密码');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (isLogin) await login(username, password);
      else await register(username.trim(), password.trim());
      navigate(next, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-world" aria-label="越南语 · 从六个声调开始">
        <div className="auth-world-brand"><span className="auth-brand-mark vi">ắ</span><span className="vi">Học tiếng Việt</span></div>
        <div className="auth-world-copy">
          <span className="auth-kicker"><i />HÀ NỘI · VIETNAMESE</span>
          <h1>学一门语言，<br />听见另一种生活。</h1>
          <p className="vi auth-world-subtitle">Một âm điệu, một thế giới mới.</p>
        </div>
        <HanoiIllustration />
        <div className="auth-tones"><span className="auth-tone-label"><Icon name="volume" size={16} />六调</span><ToneInstrument compact /></div>
      </section>

      <section className="auth-entry">
        <div className="auth-entry-inner">
          <nav className="auth-switch" aria-label="账号入口">
            <Link to={`/login?next=${encodeURIComponent(next)}`} className={isLogin ? 'is-active' : ''} aria-current={isLogin ? 'page' : undefined}>登录</Link>
            <Link to={`/register?next=${encodeURIComponent(next)}`} className={!isLogin ? 'is-active' : ''} aria-current={!isLogin ? 'page' : undefined}>注册</Link>
          </nav>
          <div className="auth-entry-heading">
            <span className="auth-entry-eyebrow vi">{isLogin ? 'Chào mừng trở lại!' : 'Bắt đầu hành trình!'}</span>
            <h2>{isLogin ? '欢迎回来' : '开始你的越南语之旅'}</h2>
          </div>
          <form className="auth-form" onSubmit={submit}>
            <div className="auth-field">
              <label htmlFor={`${id}-username`}>用户名</label>
              <div className="auth-input">
                <Icon name="user" size={20} />
                <input
                  id={`${id}-username`}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  placeholder="4–20 位字母、数字或下划线"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  minLength={isLogin ? undefined : 4}
                  maxLength={isLogin ? undefined : 20}
                  required
                  autoFocus
                />
              </div>
            </div>
            <PasswordField value={password} onChange={setPassword} />
            {!isLogin && <PasswordField value={confirm} onChange={setConfirm} confirm />}
            {error && <p className="auth-error" role="alert"><Icon name="close" size={17} />{error}</p>}
            <button className="auth-submit" type="submit" disabled={busy}>
              <span>{busy ? '正在进入…' : isLogin ? '继续学习' : '创建账号'}</span>
              {!busy && <Icon name="arrow" size={22} />}
            </button>
          </form>
          <p className="auth-alternative">{isLogin ? '第一次来？' : '已经有账号了？'}<Link to={otherLink}>{isLogin ? '创建账号' : '直接登录'}<Icon name="arrow" size={15} /></Link></p>
          <div className="auth-save-note"><Icon name="repeat" size={17} /><span>一个账号，手机与电脑接着学</span></div>
        </div>
        <Link to="/" className="auth-back"><Icon name="back" size={16} />返回首页</Link>
      </section>
    </div>
  );
}
