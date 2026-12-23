import { Ionicons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { PaperScreen } from '@/components/PaperScreen';
import { PressScale } from '@/components/PressScale';
import { ProgressMeter } from '@/components/ProgressMeter';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useLearning } from '@/features/learning';
import { colors, fonts } from '@/theme';

export default function LearnPage() {
  const { status, bundle, progress, error, reload, unitProgress } = useLearning();

  if (status === 'loading' || status === 'idle') {
    return <LoadingView message="正在铺开学习地图…" />;
  }
  if (status === 'error') {
    return <ErrorView message={error ?? undefined} onRetry={() => void reload()} />;
  }
  if (!bundle || !progress) {
    return <LoadingView message="正在整理课程…" />;
  }

  const completed = new Set(progress.completedLessonIds);

  return (
    <PaperScreen>
      {bundle.units.map((unit) => {
        const percentage = unitProgress(unit.id);
        // 当前课次 = 该单元第一个未完成的课次。
        const currentLessonId = unit.lessons.find((lesson) => !completed.has(lesson.id))?.id;

        return (
          <View key={unit.id} style={styles.unit}>
            <View style={styles.dashRow}>
              <View style={styles.dash} />
              <Text style={styles.unitEyebrow}>第 {unit.order} 站 · {unit.subtitle}</Text>
              <Text style={styles.unitPercent}>{percentage}%</Text>
            </View>
            <Text style={styles.unitTitle}>{unit.title}</Text>
            <ProgressMeter value={percentage} />
            <View style={styles.map}>
              {unit.lessons.length === 0 ? (
                <Text style={styles.emptyNode}>这一站还在准备中</Text>
              ) : (
                unit.lessons.map((lesson, i) => {
                  const key = `${unit.id}-step-${lesson.id}`;
                  const done = completed.has(lesson.id);
                  const isCurrent = lesson.id === currentLessonId;
                  const pos = { marginTop: (i % 3) * 14 };
                  return done ? (
                    <View key={key} style={[styles.node, styles.nodeDone, pos]}><Ionicons name="checkmark" size={15} color="#fff" /></View>
                  ) : isCurrent ? (
                    <View key={key} style={[styles.node, styles.nodeCurrent, pos]}><Text style={styles.nodeLetter}>{lesson.order}</Text></View>
                  ) : (
                    <View key={key} style={[styles.node, styles.nodeLocked, pos]}><Ionicons name="lock-closed" size={12} color={colors.muted} /></View>
                  );
                })
              )}
              <View style={styles.path} />
            </View>
            <View style={styles.lessons}>
              {unit.lessons.map((lesson) => {
                const done = completed.has(lesson.id);
                const isCurrent = lesson.id === currentLessonId;
                return (
                  <Link key={lesson.id} href={{ pathname: '/lesson/[lessonId]', params: { lessonId: lesson.id } }} asChild>
                    <PressScale style={StyleSheet.flatten([styles.lesson, done && styles.done])}>
                      <View style={styles.lessonLeft}>
                        <View style={[styles.badge, done ? styles.badgeDone : isCurrent ? styles.badgeCurrent : styles.badgeIdle]}>
                          {done ? <Ionicons name="checkmark" size={16} color="#fff" /> : <Text style={styles.badgeText}>{lesson.order}</Text>}
                        </View>
                        <View style={{ flex: 1, marginLeft: 12 }}>
                          <Text style={styles.lessonTitle}>{lesson.title}</Text>
                          <Text style={styles.lessonSub} numberOfLines={1}>
                            {lesson.goals.slice(0, 2).join(' · ') || '开始这一课'}
                          </Text>
                        </View>
                        <View style={styles.lessonMeta}>
                          <Text style={styles.lessonDuration}>{lesson.estimatedMinutes} 分钟</Text>
                          <Text style={[styles.lessonState, isCurrent && styles.stateCurrent]}>
                            {done ? '已完成' : isCurrent ? '进行中' : '未开始'}
                          </Text>
                        </View>
                      </View>
                    </PressScale>
                  </Link>
                );
              })}
            </View>
          </View>
        );
      })}
      {bundle.units.length === 0 ? (
        <View style={styles.emptyUnit}><Text style={styles.emptyNode}>学习地图还在绘制中，稍后再来看看。</Text></View>
      ) : null}
    </PaperScreen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  unit: { marginTop: 24 },
  dashRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  dash: { width: 22, height: 22, borderRadius: 6, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: colors.peach, transform: [{ rotate: '-6deg' }] },
  unitEyebrow: { flex: 1, fontFamily: fonts.chineseMedium, fontSize: 13, color: colors.muted },
  unitPercent: { fontFamily: fonts.chineseMedium, fontSize: 12, color: colors.orangeDeep },
  unitTitle: { marginTop: 8, fontFamily: fonts.display, fontSize: 28, color: colors.ink },
  map: { position: 'relative', marginTop: 18, padding: 26, borderWidth: 3, borderColor: colors.ink, borderRadius: 24, backgroundColor: '#F7EDD9', shadowColor: colors.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 22, overflow: 'hidden', flexWrap: 'wrap' },
  path: { position: 'absolute', left: 34, right: 34, top: '46%', height: 6, borderRadius: 6, borderWidth: 2.5, borderColor: colors.line, borderStyle: 'dashed' },
  node: { width: 31, height: 31, borderRadius: 16, borderWidth: 2.5, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  nodeDone: { backgroundColor: colors.green },
  nodeCurrent: { backgroundColor: colors.orange, width: 38, height: 38, borderRadius: 19, shadowColor: colors.ink, shadowOffset: { width: 3, height: 3 }, shadowOpacity: 1, shadowRadius: 0 },
  nodeLocked: { backgroundColor: colors.paperDeep },
  nodeLetter: { color: '#fff', fontFamily: fonts.vietnameseBold, fontSize: 13 },
  emptyNode: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  lessons: { marginTop: 13, gap: 11 },
  lesson: { padding: 14, borderWidth: 2, borderColor: colors.line, borderRadius: 18, backgroundColor: colors.surface },
  done: { backgroundColor: colors.greenPale },
  pressed: { transform: [{ translateY: 2 }] },
  lessonLeft: { flexDirection: 'row', alignItems: 'center' },
  badge: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  badgeDone: { backgroundColor: colors.green },
  badgeCurrent: { backgroundColor: colors.orange },
  badgeIdle: { backgroundColor: colors.paperDeep },
  badgeText: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink },
  lessonTitle: { fontFamily: fonts.chineseMedium, fontSize: 15, color: colors.ink },
  lessonSub: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  lessonMeta: { marginLeft: 8, alignItems: 'flex-end' },
  lessonDuration: { fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  lessonState: { marginTop: 4, fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  stateCurrent: { color: colors.orangeDeep, fontWeight: '700' },
  emptyUnit: { marginTop: 40, alignItems: 'center' },
});
