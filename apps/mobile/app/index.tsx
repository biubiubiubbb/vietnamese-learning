import { Redirect } from 'expo-router';
import { LoadingView } from '@/components/StateViews';
import { useSession } from '@/features/session';

export default function Index() {
  const { status } = useSession();

  if (status === 'loading') return <LoadingView message="正在恢复登录状态…" />;

  return <Redirect href={status === 'signed-in' ? '/(tabs)' : '/(auth)/login'} />;
}
