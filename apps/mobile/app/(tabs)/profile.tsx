import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { ConfirmDialog, useConfirmDialog } from '@/components/ConfirmDialog';
import { PaperScreen } from '@/components/PaperScreen';
import { PressScale } from '@/components/PressScale';
import { ProgressMeter } from '@/components/ProgressMeter';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useLearning } from '@/features/learning';
import { useSession } from '@/features/session';
import { colors, fonts } from '@/theme';

const rows = [
  { icon: 'volume-medium' as const, title: '默认音色', value: '女声 · 标准语速', tint: colors.tealPale },
  { icon: 'speedometer' as const, title: '播放语速', value: '标准', tint: colors.peach },
  { icon: 'server' as const, title: '内容来源', value: '云端课程库', tint: colors.greenPale },
];

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function ProfilePage() {
  const { account, signOut } = useSession();
  const { status, bundle, progress, error, reload, unitProgress, dueReviewCards, resetProgress } = useLearning();
  const router = useRouter();
  const dialog = useConfirmDialog();

  if (status === 'loading' || status === 'idle') {
    return <LoadingView message="正在整理你的学习档案…" />;
  }
  if (status === 'error') {
    return <ErrorView message={error ?? undefined} onRetry={() => void reload()} />;
  }
  if (!bundle || !progress) {
    return <LoadingView message="正在整理你的学习档案…" />;
  }

  const completedCount = progress.completedLessonIds.length;
  const dueCount = dueReviewCards().length;
  const totals = Object.values(progress.scores).reduce(
    (sum, score) => ({ correct: sum.correct + score.correct, total: sum.total + score.total }),
    { correct: 0, total: 0 },
  );
  const accuracy = totals.total > 0 ? `${Math.round((totals.correct / totals.total) * 100)}%` : '—';

  const confirmReset = () => {
    dialog.open({
      title: '重置全部学习进度',
      message: '将清空已完成的课程、成绩与全部复习卡片，此操作不可恢复。确定要重置吗？',
      buttons: [
        { text: '再想想' },
        {
          text: '确定重置',
          tone: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await resetProgress();
                dialog.open({
                  title: '已重置',
                  message: '学习进度已清空，旅程重新开始。',
                  buttons: [{ text: '知道了', tone: 'primary' }],
                });
              } catch (resetError) {
                dialog.open({
                  title: '重置失败',
                  message: messageOf(resetError, '网络不稳定，请稍后再试。'),
                  buttons: [{ text: '知道了', tone: 'primary' }],
                });
              }
            })();
          },
        },
      ],
    });
  };
  const confirmLogout = () => {
    dialog.open({
      title: '退出登录',
      message: '退出后本地会话将被清除。',
      buttons: [
        { text: '取消' },
        {
          text: '退出',
          tone: 'destructive',
          onPress: () => {
            void (async () => {
              await signOut();
              router.replace('/(auth)/login');
            })();
          },
        },
      ],
    });
  };
  return (
    <PaperScreen>
      <View style={styles.avatarRow}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{account?.displayName?.slice(0, 1) ?? '越'}</Text></View>
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={styles.name}>{account?.displayName ?? '同学'}</Text>
          <Text style={styles.level}>@{account?.username ?? 'learner'} · 已完成 {completedCount} 课</Text>
        </View>
        <PressScale onPress={confirmLogout} style={styles.editBtn} accessibilityRole="button" accessibilityLabel="退出"><Text style={styles.editText}>退出</Text></PressScale>
      </View>

      <View style={styles.statRow}>
        <View style={styles.stat}><Text style={styles.statNum}>{completedCount}</Text><Text style={styles.statLabel}>已完成课次</Text></View>
        <View style={styles.statDivider} />
        <View style={styles.stat}><Text style={styles.statNum}>{dueCount}</Text><Text style={styles.statLabel}>今日待复习</Text></View>
        <View style={styles.statDivider} />
        <View style={styles.stat}><Text style={styles.statNum}>{accuracy}</Text><Text style={styles.statLabel}>平均正确率</Text></View>
      </View>

      <Text style={styles.section}>按单元进度</Text>
      {bundle.units.map((unit) => {
        const percentage = unitProgress(unit.id);
        return (
          <View key={unit.id} style={styles.unitRow}>
            <View style={styles.unitInfo}>
              <Text style={styles.unitName}>{unit.title}</Text>
              <Text style={styles.unitMeta}>{percentage}%</Text>
            </View>
            <View style={{ flex: 1 }}><ProgressMeter value={percentage} /></View>
          </View>
        );
      })}

      <Text style={styles.section}>播放偏好</Text>
      {rows.map((row) => (
        <View key={row.title} style={styles.row}>
          <View style={[styles.rowIcon, { backgroundColor: row.tint }]}><Ionicons name={row.icon} size={18} color={colors.ink} /></View>
          <Text style={styles.rowTitle}>{row.title}</Text>
          <Text style={styles.rowValue}><Ionicons name="chevron-forward" size={13} color={colors.muted} /> {row.value}</Text>
        </View>
      ))}

      <Text style={styles.section}>数据</Text>
      <PressScale onPress={confirmReset} style={styles.danger} accessibilityRole="button" accessibilityLabel="重置全部学习进度">
        <Ionicons name="refresh" size={17} color={colors.red} />
        <Text style={styles.dangerText}>重置全部学习进度</Text>
      </PressScale>
      <ConfirmDialog dialog={dialog.dialog} onClose={dialog.close} />
    </PaperScreen>
  );
}

const styles = StyleSheet.create({
  avatarRow: { flexDirection: 'row', alignItems: 'center', marginTop: 22 },
  avatar: { width: 58, height: 58, borderRadius: 29, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.display, fontSize: 27, color: '#fff' },
  name: { fontFamily: fonts.display, fontSize: 23, color: colors.ink },
  level: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  editBtn: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.surface },
  editText: { fontFamily: fonts.chineseMedium, fontSize: 12, color: colors.red },
  statRow: { flexDirection: 'row', alignItems: 'center', marginTop: 23, padding: 17, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 20, backgroundColor: colors.surface, shadowColor: colors.ink, shadowOffset: { width: 4, height: 4 }, shadowOpacity: 1, shadowRadius: 0 },
  stat: { flex: 1, alignItems: 'center' },
  statNum: { fontFamily: fonts.display, fontSize: 23, color: colors.ink },
  statLabel: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  statDivider: { width: 1.5, height: 33, backgroundColor: colors.line },
  section: { marginTop: 27, marginBottom: 11, fontFamily: fonts.display, fontSize: 20, color: colors.ink },
  unitRow: { marginBottom: 13, gap: 6 },
  unitInfo: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  unitName: { fontFamily: fonts.chineseMedium, fontSize: 13, color: colors.ink },
  unitMeta: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1.5, borderBottomColor: colors.line },
  rowIcon: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowTitle: { flex: 1, fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink },
  rowValue: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  danger: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, paddingVertical: 14, borderTopWidth: 1.5, borderTopColor: colors.line },
  dangerText: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.red },
});
