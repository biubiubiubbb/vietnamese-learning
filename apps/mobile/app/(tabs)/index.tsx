import { Ionicons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AudioButton } from '@/components/AudioButton';
import { PaperScreen } from '@/components/PaperScreen';
import { PressScale } from '@/components/PressScale';
import { ProgressMeter } from '@/components/ProgressMeter';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useLearning } from '@/features/learning';
import { useSession } from '@/features/session';
import { colors, fonts } from '@/theme';

export default function HomePage() {
  const { account } = useSession();
  const { status, bundle, progress, error, reload, unitProgress, dueReviewCards } = useLearning();

  if (status === 'loading' || status === 'idle') {
    return <LoadingView message="正在加载今天的学习内容…" />;
  }
  if (status === 'error') {
    return <ErrorView message={error ?? undefined} onRetry={() => void reload()} />;
  }
  if (!bundle || !progress) {
    return <LoadingView message="正在整理课程…" />;
  }

  const completed = new Set(progress.completedLessonIds);
  const lessonEntries = bundle.units.flatMap((unit) =>
    unit.lessons.map((lesson) => ({ unit, lesson })),
  );
  const current = lessonEntries.find((entry) => !completed.has(entry.lesson.id)) ?? lessonEntries[lessonEntries.length - 1];

  const dueCards = dueReviewCards()
    .slice(0, 2)
    .map((card) => {
      if (card.kind === 'vocab') {
        const item = bundle.vocab.find((vocab) => vocab.id === card.itemId);
        return { key: `vocab-${card.itemId}`, kind: '词汇', vi: item?.vi ?? '—', zh: item?.zh ?? '词条已更新' };
      }
      const item = bundle.sentences.find((sentence) => sentence.id === card.itemId);
      return { key: `sentence-${card.itemId}`, kind: '句子', vi: item?.vi ?? '—', zh: item?.zh ?? '句子已更新' };
    });

  const tone = bundle.pronunciation?.tones?.[0];
  const toneName = tone?.name ?? '声调';
  const toneVi = tone?.example.vi ?? 'Xin chào';
  const toneZh = tone?.example.zh ?? '你好';

  return (
    <PaperScreen>
      <View style={styles.helloRow}>
        <View>
          <Text style={styles.hello}>你好，{account?.displayName ?? '同学'}</Text>
          <Text style={styles.helloVi}>Chào buổi sáng ☀</Text>
        </View>
        <View style={styles.flag}><Text style={styles.flagText}>🇻🇳</Text></View>
      </View>

      {current ? (
        <Link
          href={{ pathname: '/lesson/[lessonId]', params: { lessonId: current.lesson.id } }}
          asChild
        >
          <PressScale style={styles.hero}>
            <Text style={styles.heroChip}>继续学习</Text>
            <Text style={styles.heroTitle}>{current.unit.title}</Text>
            <Text style={styles.heroSubtitle}>第 {current.lesson.order} 课 · {current.lesson.title}</Text>
            <View style={styles.goalRow}>
              {current.lesson.goals.slice(0, 2).map((goal, index) => (
                <View
                  key={`${current.lesson.id}-goal-${index}`}
                  style={[styles.goalTag, { backgroundColor: index === 0 ? colors.yellow : colors.tealPale }]}
                >
                  <Text style={styles.goalText}>{goal}</Text>
                </View>
              ))}
            </View>
            <ProgressMeter value={unitProgress(current.unit.id)} />
            <View style={styles.heroBottom}>
              <Text style={styles.heroMeta}>
                {current.lesson.estimatedMinutes} 分钟 · 共 {current.lesson.goals.length} 个目标
              </Text>
              <View style={styles.continueBtn}><Text style={styles.continueText}>继续 →</Text></View>
            </View>
          </PressScale>
        </Link>
      ) : (
        <View style={styles.hero}>
          <Text style={styles.heroChip}>稍等一下</Text>
          <Text style={styles.heroTitle}>课程正在准备中</Text>
          <Text style={styles.heroSubtitle}>新内容上架后，这里会出现你的第一课。</Text>
        </View>
      )}

      <Text style={styles.section}>今日待复习</Text>
      {dueCards.length === 0 ? (
        <View style={[styles.reviewCard, styles.reviewEmpty]}>
          <Text style={styles.reviewEmptyTitle}>今天没有待复习的卡片</Text>
          <Text style={styles.reviewEmptySub}>新学的词和句子会在这里排队等你。</Text>
          <Link href="/review" asChild>
            <Pressable><Text style={styles.reviewEmptyLink}>去复习页看看 →</Text></Pressable>
          </Link>
        </View>
      ) : (
        <View style={styles.reviewRow}>
          {dueCards.map((card) => (
            <View key={card.key} style={styles.reviewCard}>
              <View style={styles.reviewTop}>
                <Text style={styles.reviewKind}>{card.kind}</Text>
                <Link href="/review" asChild><Pressable><Ionicons name="refresh" size={16} color={colors.teal} /></Pressable></Link>
              </View>
              <Text style={styles.reviewVi}>{card.vi}</Text>
              <Text style={styles.reviewZh}>{card.zh}</Text>
            </View>
          ))}
          <Link href="/review" asChild>
            <Pressable style={[styles.reviewCard, styles.reviewMore]}>
              <Ionicons name="arrow-forward" size={22} color={colors.ink} />
              <Text style={styles.reviewMoreText}>开始复习</Text>
            </Pressable>
          </Link>
        </View>
      )}

      <View style={styles.warmup}>
        <View style={styles.warmupHead}>
          <AudioButton compact text={toneVi} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.warmupTitle}>发音热身 · {toneName}</Text>
            <Text style={styles.warmupSub}>听一听，今天的声音状态怎么样？</Text>
          </View>
        </View>
        <View style={styles.warmupBody}>
          <Text style={styles.warmupVi}>{toneVi}</Text>
          <Text style={styles.warmupZh}>({toneZh})</Text>
        </View>
      </View>
    </PaperScreen>
  );
}

const styles = StyleSheet.create({
  helloRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 },
  hello: { fontFamily: fonts.display, fontSize: 25, color: colors.ink },
  helloVi: { marginTop: 3, fontFamily: fonts.vietnamese, fontSize: 13, color: colors.muted },
  flag: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  flagText: { fontSize: 21 },
  pressed: { transform: [{ translateY: 2 }] },
  hero: { marginTop: 23, padding: 18, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 22, backgroundColor: colors.surface, shadowColor: colors.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0 },
  heroChip: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.orange, color: '#fff', fontFamily: fonts.chineseMedium, fontSize: 12, overflow: 'hidden' },
  heroTitle: { marginTop: 13, fontFamily: fonts.display, fontSize: 27, color: colors.ink },
  heroSubtitle: { marginTop: 4, fontFamily: fonts.chinese, fontSize: 14, color: colors.muted },
  goalRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, marginBottom: 15 },
  goalTag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9, borderWidth: 1.5, borderColor: colors.line },
  goalText: { fontFamily: fonts.chineseMedium, fontSize: 12, color: colors.ink },
  heroBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 },
  heroMeta: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  continueBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.yellow },
  continueText: { fontFamily: fonts.chineseMedium, fontSize: 13, color: colors.ink },
  section: { marginTop: 27, fontFamily: fonts.display, fontSize: 21, color: colors.ink },
  reviewRow: { flexDirection: 'row', gap: 11, marginTop: 12 },
  reviewCard: { flex: 1, minWidth: 0, padding: 13, borderWidth: 2, borderColor: colors.line, borderRadius: 16, backgroundColor: colors.surface },
  reviewTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewKind: { color: colors.teal, fontFamily: fonts.chineseMedium, fontSize: 11 },
  reviewVi: { marginTop: 7, fontFamily: fonts.vietnameseBold, fontSize: 17, color: colors.ink },
  reviewZh: { marginTop: 2, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  reviewMore: { alignItems: 'center', justifyContent: 'center', borderColor: colors.ink, borderStyle: 'dashed', backgroundColor: 'transparent' },
  reviewMoreText: { marginTop: 6, fontFamily: fonts.chineseMedium, fontSize: 12, color: colors.ink },
  reviewEmpty: { marginTop: 12, flex: 0, width: '100%', borderColor: colors.ink, borderStyle: 'dashed', backgroundColor: 'transparent' },
  reviewEmptyTitle: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink },
  reviewEmptySub: { marginTop: 4, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  reviewEmptyLink: { marginTop: 9, fontFamily: fonts.chineseMedium, fontSize: 12, color: colors.orangeDeep },
  warmup: { marginTop: 26, padding: 16, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 20, backgroundColor: colors.peach },
  warmupHead: { flexDirection: 'row', alignItems: 'center' },
  warmupTitle: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink },
  warmupSub: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 12, color: '#7a5a44' },
  warmupBody: { marginTop: 14, padding: 14, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.surface, alignItems: 'center' },
  warmupVi: { fontFamily: fonts.vietnameseBold, fontSize: 30, color: colors.ink },
  warmupZh: { marginTop: 4, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
});
