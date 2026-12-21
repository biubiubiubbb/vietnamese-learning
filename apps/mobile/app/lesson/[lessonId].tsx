import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { LessonDetailDto, VocabDto } from '@viet/mobile-contracts';
import { contentApi } from '@/api/endpoints';
import { AudioButton } from '@/components/AudioButton';
import { ConfirmDialog, useConfirmDialog } from '@/components/ConfirmDialog';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useLearning } from '@/features/learning';
import { colors, fonts } from '@/theme';

const POS_LABELS: Record<string, string> = {
  n: '名词',
  v: '动词',
  adj: '形容词',
  adv: '副词',
  pron: '代词',
  num: '数词',
  clf: '量词',
  prep: '介词',
  conj: '连词',
  part: '助词',
  phrase: '短语',
};

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function LessonPage() {
  const router = useRouter();
  const params = useLocalSearchParams<{ lessonId?: string }>();
  const lessonId = typeof params.lessonId === 'string' ? params.lessonId : undefined;
  const { bundle, progress, completeLesson } = useLearning();

  const [detail, setDetail] = useState<LessonDetailDto | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeLine, setActiveLine] = useState<string | null>(null);
  const dialog = useConfirmDialog();

  const load = useCallback(async () => {
    if (!lessonId) {
      setStatus('error');
      setError('没有找到这一课。');
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const nextDetail = await contentApi.lesson(lessonId);
      setDetail(nextDetail);
      setStatus('ready');
    } catch (loadError) {
      setStatus('error');
      setError(messageOf(loadError, '课次加载失败，请稍后重试'));
    }
  }, [lessonId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === 'loading') return <LoadingView message="正在翻到这一课…" />;
  if (status === 'error') return <ErrorView message={error ?? undefined} onRetry={() => void load()} />;
  if (!detail) return <LoadingView message="正在整理课程…" />;

  const unit = bundle?.units.find((item) => item.id === detail.unitId);
  const summary = unit?.lessons.find((lesson) => lesson.id === detail.id);
  const completed = progress?.completedLessonIds.includes(detail.id) ?? false;
  const lessonVocab = detail.vocabIds
    .map((vocabId) => bundle?.vocab.find((vocab) => vocab.id === vocabId))
    .filter((vocab): vocab is VocabDto => Boolean(vocab));

  const finish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await completeLesson(detail.id);
      router.replace('/(tabs)/learn');
    } catch (finishError) {
      dialog.open({
        title: '没能记下这一课',
        message: messageOf(finishError, '同步失败，请稍后再试。'),
        buttons: [{ text: '知道了', tone: 'primary' }],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.ink} /></Pressable>
        <View style={{ flex: 1, marginHorizontal: 12 }}>
          <Text style={styles.topTitle} numberOfLines={1}>{detail.title}</Text>
          <Text style={styles.topSub}>
            第 {detail.order} 课 · {summary?.estimatedMinutes ?? 10} 分钟 · 词汇 {detail.vocabIds.length}
          </Text>
        </View>
        <View style={styles.voice}><Ionicons name="volume-medium" size={16} color={colors.ink} /><Text style={styles.voiceText}>标准音</Text></View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.section}>本课目标</Text>
        <View style={styles.goalCard}>
          {detail.goals.length > 0 ? (
            detail.goals.map((goal, index) => (
              <Text key={`goal-${index}`} style={[styles.goalTitle, index > 0 && styles.goalSpacing]}>
                {index + 1}. {goal}
              </Text>
            ))
          ) : (
            <Text style={styles.goalSub}>这一课没有额外目标，直接开始听读吧。</Text>
          )}
        </View>

        {detail.dialogues.length > 0 ? (
          <>
            <Text style={styles.section}>听对话</Text>
            {detail.dialogues.map((dialogue) => (
              <View key={dialogue.id} style={styles.dialogueBlock}>
                {detail.dialogues.length > 1 ? <Text style={styles.dialogueTitle}>{dialogue.title}</Text> : null}
                <View style={styles.dialogue}>
                  {dialogue.lines.map((line, i) => {
                    const lineKey = `${dialogue.id}-${i}`;
                    const isA = i % 2 === 0;
                    return (
                      <View key={lineKey} style={styles.lineRow}>
                        <View style={[styles.speaker, isA ? styles.speakerA : styles.speakerB]}>
                          <Text style={styles.speakerText}>{line.speaker.slice(0, 1)}</Text>
                        </View>
                        <Pressable
                          style={[styles.bubble, isA ? styles.bubbleA : styles.bubbleB, activeLine === lineKey && styles.bubbleActive]}
                          onPress={() => setActiveLine(lineKey)}
                        >
                          <Text style={styles.lineVi}>{line.vi}</Text>
                          <Text style={styles.lineZh}>{line.zh}</Text>
                          <View style={styles.lineAudio}><AudioButton compact text={line.vi} /></View>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </>
        ) : null}

        {detail.grammar.length > 0 ? (
          <>
            <Text style={styles.section}>语法贴士</Text>
            {detail.grammar.map((point) => (
              <View key={point.id} style={styles.grammarCard}>
                <Text style={styles.grammarTitle}>{point.title}</Text>
                <Text style={styles.grammarBody}>{point.explanation}</Text>
                {point.examples.map((example, index) => (
                  <View key={`${point.id}-example-${index}`} style={styles.exampleBox}>
                    <Text style={styles.exampleVi}>{example.vi}</Text>
                    <Text style={styles.exampleZh}>{example.zh}</Text>
                  </View>
                ))}
                {point.tips?.length ? (
                  <View style={styles.tips}>
                    {point.tips.map((tip, index) => (
                      <Text key={`${point.id}-tip-${index}`} style={styles.tipText}>· {tip}</Text>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </>
        ) : null}

        <View style={styles.wordsHead}>
          <Text style={styles.section}>本课新词</Text>
          <Text style={styles.wordsCount}>{lessonVocab.length} 个</Text>
        </View>
        {lessonVocab.length === 0 ? (
          <View style={styles.wordRow}><Text style={styles.wordZh}>这节课暂时没有新词。</Text></View>
        ) : (
          lessonVocab.map((word) => (
            <View key={word.id} style={styles.wordRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.wordVi}>{word.vi}</Text>
                <Text style={styles.wordZh}>{word.zh}</Text>
              </View>
              <View style={styles.wordChip}><Text style={styles.wordPos}>{POS_LABELS[word.pos] ?? word.pos}</Text></View>
              <AudioButton compact text={word.vi} />
            </View>
          ))
        )}

        {detail.sentences.length > 0 ? (
          <>
            <Text style={styles.section}>本课句子</Text>
            {detail.sentences.map((sentence) => (
              <View key={sentence.id} style={styles.sentenceRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sentenceVi}>{sentence.vi}</Text>
                  <Text style={styles.sentenceZh}>{sentence.zh}</Text>
                </View>
                <AudioButton compact text={sentence.vi} />
              </View>
            ))}
          </>
        ) : null}

        <PrimaryButton
          label={completed ? '已完成 · 返回学习地图' : saving ? '正在记录…' : '学完了，记一笔 →'}
          tone={completed ? 'paper' : 'orange'}
          disabled={saving}
          style={{ marginTop: 28 }}
          onPress={() => {
            if (completed) {
              router.replace('/(tabs)/learn');
              return;
            }
            void finish();
          }}
        />
      </ScrollView>
      <ConfirmDialog dialog={dialog.dialog} onClose={dialog.close} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 2, borderBottomColor: colors.ink, backgroundColor: colors.surface },
  back: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.paperDeep },
  topTitle: { fontFamily: fonts.chineseMedium, fontSize: 16, color: colors.ink },
  topSub: { marginTop: 2, fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.yellowPale },
  voiceText: { fontFamily: fonts.chineseMedium, fontSize: 11, color: colors.ink },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  section: { marginTop: 27, marginBottom: 10, fontFamily: fonts.display, fontSize: 21, color: colors.ink },
  goalCard: { padding: 16, borderWidth: 2, borderColor: colors.ink, borderRadius: 18, backgroundColor: colors.peach },
  goalTitle: { fontFamily: fonts.chineseMedium, fontSize: 15, color: colors.ink, lineHeight: 23 },
  goalSpacing: { marginTop: 6 },
  goalSub: { fontFamily: fonts.chinese, fontSize: 12, color: '#7a5a44' },
  dialogueBlock: { marginBottom: 14 },
  dialogueTitle: { marginBottom: 8, fontFamily: fonts.chineseMedium, fontSize: 13, color: colors.muted },
  dialogue: { padding: 15, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 22, backgroundColor: colors.surface, shadowColor: colors.ink, shadowOffset: { width: 4, height: 4 }, shadowOpacity: 1, shadowRadius: 0 },
  lineRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  speaker: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  speakerA: { backgroundColor: colors.orange },
  speakerB: { backgroundColor: colors.teal },
  speakerText: { color: '#fff', fontFamily: fonts.chineseMedium, fontSize: 13 },
  bubble: { flex: 1, padding: 12, borderRadius: 14, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.paper },
  bubbleA: { borderTopLeftRadius: 4 },
  bubbleB: { borderTopRightRadius: 4 },
  bubbleActive: { borderColor: colors.yellow, backgroundColor: '#FFF9E3' },
  lineVi: { paddingRight: 34, fontFamily: fonts.vietnameseBold, fontSize: 15, color: colors.ink, lineHeight: 24 },
  lineZh: { marginTop: 4, paddingRight: 34, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  lineAudio: { position: 'absolute', right: 10, top: 10 },
  grammarCard: { marginBottom: 12, padding: 16, borderWidth: 2, borderColor: colors.line, borderRadius: 18, backgroundColor: colors.surface },
  grammarTitle: { fontFamily: fonts.chineseMedium, fontSize: 16, color: colors.ink },
  grammarBody: { marginTop: 6, fontFamily: fonts.chinese, fontSize: 13, color: '#5c4a36', lineHeight: 21 },
  exampleBox: { marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 2, borderColor: colors.teal, backgroundColor: colors.tealPale },
  exampleVi: { fontFamily: fonts.vietnameseBold, fontSize: 16, color: colors.ink },
  exampleZh: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  tips: { marginTop: 10 },
  tipText: { fontFamily: fonts.chinese, fontSize: 12, lineHeight: 20, color: colors.muted },
  wordsHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 },
  wordsCount: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  wordRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 10, borderWidth: 2, borderColor: colors.line, borderRadius: 16, backgroundColor: colors.surface },
  wordVi: { fontFamily: fonts.vietnameseBold, fontSize: 17, color: colors.ink },
  wordZh: { marginTop: 2, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  wordChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.peach, borderWidth: 1.5, borderColor: colors.line },
  wordPos: { fontFamily: fonts.chineseMedium, fontSize: 11, color: colors.ink },
  sentenceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, marginBottom: 10, borderWidth: 2, borderColor: colors.line, borderRadius: 16, backgroundColor: colors.surface },
  sentenceVi: { fontFamily: fonts.vietnameseBold, fontSize: 15, color: colors.ink, lineHeight: 22 },
  sentenceZh: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
});
