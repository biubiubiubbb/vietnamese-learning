import { createContext, type PropsWithChildren, useContext, useEffect, useState } from 'react';
import type { AccountDto } from '@viet/mobile-contracts';
import {
  clearSession,
  restoreSession,
  saveSession,
  setSessionExpiredHandler,
} from '@/api/client';
import { authApi } from '@/api/endpoints';

export type SessionStatus = 'loading' | 'signed-out' | 'signed-in';

type Session = {
  status: SessionStatus;
  account: AccountDto | null;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string, displayName?: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [account, setAccount] = useState<AccountDto | null>(null);

  // 冷启动时用本地 refreshToken 恢复登录态。
  useEffect(() => {
    let active = true;
    void (async () => {
      const restored = await restoreSession();
      if (!active) return;
      setAccount(restored);
      setStatus(restored ? 'signed-in' : 'signed-out');
    })();
    return () => {
      active = false;
    };
  }, []);

  // refresh 彻底失败时，client 会通知这里自动退回登录态。
  useEffect(() => {
    setSessionExpiredHandler(() => {
      setAccount(null);
      setStatus('signed-out');
    });
    return () => setSessionExpiredHandler(null);
  }, []);

  const signIn = async (username: string, password: string) => {
    const session = await authApi.login(username, password);
    await saveSession(session);
    setAccount(session.account);
    setStatus('signed-in');
  };

  const signUp = async (username: string, password: string, displayName?: string) => {
    const session = await authApi.register(username, password, displayName);
    await saveSession(session);
    setAccount(session.account);
    setStatus('signed-in');
  };

  const signOut = async () => {
    await clearSession();
    setAccount(null);
    setStatus('signed-out');
  };

  return (
    <SessionContext.Provider value={{ status, account, signIn, signUp, signOut }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession 必须在 SessionProvider 内使用');
  return session;
}
