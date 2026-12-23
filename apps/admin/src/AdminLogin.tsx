import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api';
import HanoiArt from './HanoiArt';
import { Banner, Button, Field, PasswordInput, TextInput } from './ui';

export default function AdminLogin() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const next: { username?: string; password?: string } = {};
    if (!username.trim()) next.username = '请输入账号';
    if (!password.trim()) next.password = '请输入密码';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setLoading(true);
    setError('');
    try {
      await api.post('/api/auth/login', { username: username.trim(), password });
      navigate('/admin', { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="admin-login">
      <section className="admin-login-scene">
        <div className="admin-login-brand"><span className="admin-brand-mark">越</span><span>越语学堂</span></div>
        <div className="admin-login-copy"><span className="admin-eyebrow">HÀ NỘI · STUDIO</span><h2>把每一份内容，<br />编进学习手账。</h2></div>
        <HanoiArt />
        <span className="admin-login-foot">越南语 · 北部音 · 内容工作台</span>
      </section>
      <section className="admin-login-panel">
        <div className="admin-login-card">
          <span className="admin-eyebrow">XIN CHÀO</span>
          <h1>越语学堂 · 内容中后台</h1>
          {error && <Banner tone="err">{error}</Banner>}
          <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            <Field label="账号" error={errors.username}>
              <TextInput value={username} onChange={(value) => { setUsername(value); if (errors.username) setErrors((prev) => ({ ...prev, username: undefined })); }} placeholder="admin" />
            </Field>
            <Field label="密码" error={errors.password}>
              <PasswordInput value={password} onChange={(value) => { setPassword(value); if (errors.password) setErrors((prev) => ({ ...prev, password: undefined })); }} placeholder="请输入密码" invalid={Boolean(errors.password)} />
            </Field>
            <Button variant="primary" type="submit" loading={loading}>{loading ? '登录中…' : '登录'}</Button>
          </form>
        </div>
      </section>
    </main>
  );
}
