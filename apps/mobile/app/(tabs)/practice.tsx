import { Ionicons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AudioButton } from '@/components/AudioButton';
import { PaperScreen } from '@/components/PaperScreen';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useLearning } from '@/features/learning';
import { TONELESS_HINT } from '@/features/practice-copy';
import { colors, fonts } from '@/theme';

const kinds = [
  { id: 'listen-v', icon: 'ear-outline', title: '听词选义', desc: '听懂发音，选出中文意思', color: colors.orange, tint: '#FFE8D8' },
  { id: 'listen-s', icon: 'chatbubbles-outline', title: '听句选中文', desc: '听整句，理解大意', color: colors.teal, tint: colors.tealPale },
  { id: 'dictation', icon: 'create-outline', title: '五句听写', desc: '写下听到的五个句子', color: '#7FB77E', tint: colors.greenPale },
  { id: 'tone', icon: 'pricetags-outline', title: '补声调', desc: '给单词补上正确的声调', color: '#6FB3D2', tint: '#E8F4FB' },
  { id: 'zh-vi', icon: 'swap-horizontal-outline', title: '中译越', desc: '把中文句子翻成越南语', color: '#A78BFA', tint: '#F1EBFE' },
] as const;

type KindId = (typeof kinds)[number]['id'];

export default function PracticePage() {
  const { status, bundle, error, reload } = useLearning();

  if (status === 'loading' || status === 'idle') {
    return <LoadingView message="正在准备练习题…" />;
  }
  if (status === 'error') {
    return <ErrorView message={error ?? undefined} onRetry={() => void reload()} />;
  }
  if (!bundle) {
    return <LoadingView message="正在准备练习题…" />;
  }

  // 题数按真实可用的词汇/句子数量收敛，避免文案误导。
  const counts: Record<KindId, number> = {
    'listen-v': Math.min(8, bundle.vocab.length),
    'listen-s': Math.min(8, bundle.sentences.length),
    dictation: Math.min(5, bundle.sentences.length),
    tone: Math.min(8, bundle.vocab.length),
    'zh-vi': Math.min(8, bundle.sentences.length),
  };
  const previewWords = bundle.vocab.slice(0, 5);

  return (
    <PaperScreen>
      <Text style={styles.intro}>掌握得怎么样？换个方式检验一下。</Text>
      <View style={styles.grid}>
        {kinds.map((kind) => (
          <Link key={kind.id} href="/practice" asChild>
            <Pressable style={({ pressed }) => [styles.card, { backgroundColor: kind.tint }, pressed && styles.pressed]}>
              <View style={[styles.iconWrap, { backgroundColor: kind.color }]}><Ionicons name={kind.icon} size={21} color="#fff" /></View>
              <Text style={styles.cardTitle}>{kind.title}</Text>
              <Text style={styles.cardDesc}>{kind.desc}</Text>
              <Text style={[styles.num, { color: kind.color }]}>{counts[kind.id]} 题</Text>
            </Pressable>
          </Link>
        ))}
      </View>
      <View style={styles.rule}>
        <Text style={styles.ruleTitle}>答题小抄</Text>
        <Text style={styles.ruleText}>{TONELESS_HINT}</Text>
      </View>
      <View style={styles.preview}>
        <Text style={styles.previewTitle}>高频词抢先练</Text>
        {previewWords.length === 0 ? (
          <Text style={styles.previewEmpty}>高频词还在准备中，先去学一节课吧。</Text>
        ) : (
          previewWords.map((item) => (
            <View key={item.id} style={styles.previewRow}>
              <Text style={styles.previewVi}>{item.vi}</Text>
              <Text style={styles.previewZh} numberOfLines={1}>{item.zh}{item.tags.length ? ` · ${item.tags.join(' / ')}` : ''}</Text>
              <AudioButton compact text={item.vi} />
            </View>
          ))
        )}
      </View>
    </PaperScreen>
  );
}

const styles = StyleSheet.create({
  intro: { marginTop: 18, fontFamily: fonts.chinese, fontSize: 13, color: colors.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 15 },
  card: { width: '48.5%', padding: 15, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 19, shadowColor: colors.ink, shadowOffset: { width: 4, height: 4 }, shadowOpacity: 1, shadowRadius: 0 },
  pressed: { transform: [{ translateX: 2 }, { translateY: 2 }], shadowOpacity: 0 },
  iconWrap: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { marginTop: 11, fontFamily: fonts.chineseMedium, fontSize: 15, color: colors.ink },
  cardDesc: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  num: { marginTop: 9, fontFamily: fonts.chineseMedium, fontSize: 12 },
  rule: { marginTop: 24, padding: 15, borderRadius: 17, borderWidth: 2, borderColor: '#D69A23', backgroundColor: '#FFF7D8' },
  ruleTitle: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink },
  ruleText: { marginTop: 5, fontFamily: fonts.chinese, fontSize: 12, color: '#6b5a3a', lineHeight: 19 },
  preview: { marginTop: 26, padding: 16, borderWidth: 2, borderColor: colors.line, borderRadius: 19, backgroundColor: colors.surface },
  previewTitle: { marginBottom: 10, fontFamily: fonts.display, fontSize: 19, color: colors.ink },
  previewEmpty: { paddingVertical: 8, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1.5, borderBottomColor: colors.line },
  previewVi: { flex: 1.4, fontFamily: fonts.vietnameseBold, fontSize: 16, color: colors.ink },
  previewZh: { flex: 2.1, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
});
