import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ContentBundleDto } from '@viet/mobile-contracts';
import { AudioButton } from '@/components/AudioButton';
import { PaperScreen } from '@/components/PaperScreen';
import { PressScale } from '@/components/PressScale';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useLearning } from '@/features/learning';
import { TONELESS_HINT } from '@/features/practice-copy';
import {
  buildPracticeSession,
  isPracticeCorrect,
  planPracticeGrades,
  PRACTICE_TOTAL,
  type PracticeKindId,
  type PracticeQuestion,
  type PracticeResult,
  type PracticeSubmission,
} from '@/features/practice-session';
import { colors, fonts } from '@/theme';

const kinds = [
  { id: 'listen-v', icon: 'ear-outline', title: '听词选义', desc: '听懂发音，选出中文意思', color: colors.orange, tint: '#FFE8D8' },
  { id: 'listen-s', icon: 'chatbubbles-outline', title: '听句选中文', desc: '听整句，理解大意', color: colors.teal, tint: colors.tealPale },
  { id: 'dictation', icon: 'create-outline', title: '五句听写', desc: '写下听到的五个句子', color: '#7FB77E', tint: colors.greenPale },
  { id: 'tone', icon: 'pricetags-outline', title: '补声调', desc: '给单词补上正确的声调', color: '#6FB3D2', tint: '#E8F4FB' },
  { id: 'zh-vi', icon: 'swap-horizontal-outline', title: '中译越', desc: '把中文句子翻成越南语', color: '#A78BFA', tint: '#F1EBFE' },
] as const satisfies ReadonlyArray<{
  id: PracticeKindId;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
  color: string;
  tint: string;
}>;

type Phase = 'home' | 'playing' | 'result';

export default function PracticePage() {
  const { status, bundle, error, reload, gradeCard } = useLearning();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('home');
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean } | null>(null);
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const submissions = useRef<Record<string, PracticeSubmission>>({});

  const current = questions[index];
  const total = questions.length;

  const startSession = useCallback((source: ContentBundleDto) => {
    submissions.current = {};
    setQuestions(buildPracticeSession(source));
    setIndex(0);
    setDraft('');
    setFeedback(null);
    setResult(null);
    setSaveError(null);
    setSaving(false);
    setPhase('playing');
  }, []);

  const goHome = useCallback(() => {
    setPhase('home');
    setQuestions([]);
    setIndex(0);
    setDraft('');
    setFeedback(null);
    setResult(null);
    setSaveError(null);
  }, []);

  const finishSession = useCallback(
    async (all: PracticeQuestion[], answers: Record<string, PracticeSubmission>) => {
      const next = planPracticeGrades(all, answers);
      setResult(next);
      setPhase('result');
      setSaving(true);
      setSaveError(null);
      try {
        for (const plan of next.grades) {
          await gradeCard(plan.kind, plan.itemId, plan.grade);
        }
      } catch (saveFailure) {
        setSaveError(saveFailure instanceof Error && saveFailure.message ? saveFailure.message : '进度没有同步成功，请稍后重试');
      } finally {
        setSaving(false);
      }
    },
    [gradeCard],
  );

  const record = useCallback(
    (question: PracticeQuestion, submission: PracticeSubmission) => {
      submissions.current = { ...submissions.current, [question.id]: submission };
      setFeedback({ ok: isPracticeCorrect(question, submission) });
    },
    [],
  );

  const submitText = useCallback(() => {
    if (!current || feedback || current.options) return;
    record(current, { text: draft });
  }, [current, draft, feedback, record]);

  const next = useCallback(() => {
    if (!current || !feedback) return;
    if (index + 1 < total) {
      setIndex(index + 1);
      setDraft('');
      setFeedback(null);
      return;
    }
    void finishSession(questions, submissions.current);
  }, [current, feedback, finishSession, index, questions, total]);

  const previewWords = useMemo(() => (bundle ? bundle.vocab.slice(0, 5) : []), [bundle]);

  if (status === 'loading' || status === 'idle') {
    return <LoadingView message="正在准备练习题…" />;
  }
  if (status === 'error') {
    return <ErrorView message={error ?? undefined} onRetry={() => void reload()} />;
  }
  if (!bundle) {
    return <LoadingView message="正在准备练习题…" />;
  }

  if (phase === 'playing' && current) {
    const isLast = index + 1 >= total;
    const answered = feedback !== null;
    return (
      <PaperScreen>
        <View style={styles.sessionBody}>
          <View style={styles.sessionTop}>
            <Pressable
              accessibilityRole="button"
              onPress={goHome}
              style={styles.quit}
            >
              <Ionicons name="close" size={16} color={colors.muted} />
              <Text style={styles.quitText}>退出练习</Text>
            </Pressable>
            <Text testID="practice-kind" style={styles.progress}>
              {current.kindLabel} · 第 {index + 1} / {total} 题
            </Text>
          </View>

          <View testID={`practice-question-${current.cardKind}:${current.cardItemId}`} style={styles.questionCard}>
            <Text style={styles.prompt}>{current.prompt}</Text>
            {current.audio ? (
              <View style={styles.audioRow}>
                <AudioButton text={current.audio} />
                <Text style={styles.audioHint}>点喇叭听发音，可重复播放</Text>
              </View>
            ) : null}
            {current.display ? (
              <Text testID="practice-display" style={styles.display}>{current.display}</Text>
            ) : null}
            {current.sub ? <Text style={styles.sub}>{current.sub}</Text> : null}

            {current.options ? (
              <View style={styles.options}>
                {current.options.map((option, optionIndex) => {
                  const chosen = submissions.current[current.id]?.choiceIndex === optionIndex;
                  const isAnswer = answered && optionIndex === current.answerIndex;
                  const isWrongChoice = answered && chosen && !isAnswer;
                  return (
                    <Pressable
                      key={option}
                      testID="practice-option"
                      accessibilityRole="button"
                      disabled={answered}
                      onPress={() => record(current, { choiceIndex: optionIndex })}
                      style={[
                        styles.option,
                        isAnswer && styles.optionRight,
                        isWrongChoice && styles.optionWrong,
                      ]}
                    >
                      <Text style={styles.optionText}>{option}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <TextInput
                testID="practice-input"
                value={draft}
                onChangeText={setDraft}
                editable={!answered}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={current.kind === 'tone' ? '带声调写一遍，如 xin chào' : '写出越南语'}
                placeholderTextColor={colors.muted}
                onSubmitEditing={submitText}
                style={styles.input}
              />
            )}
            <Text style={styles.hint}>
              {current.kind === 'tone'
                ? '这题要写出完整声调，如「xin chào」。'
                : current.options
                  ? '选一个你觉得最对的答案。'
                  : TONELESS_HINT}
            </Text>
          </View>

          {feedback ? (
            <View
              testID="practice-feedback"
              style={[styles.feedback, feedback.ok ? styles.feedbackRight : styles.feedbackWrong]}
            >
              <Text style={[styles.feedbackTitle, feedback.ok ? styles.rightText : styles.wrongText]}>
                {feedback.ok ? '✓ 答对了' : '✗ 答错了'}
              </Text>
              <Text style={styles.feedbackAnswer}>
                正确答案：{current.answerText}（{current.answerZh}）
              </Text>
            </View>
          ) : null}

          {current.options ? (
            <PrimaryButton
              label={answered ? (isLast ? '看结果' : '下一题') : '请选择一个答案'}
              disabled={!answered}
              onPress={answered ? next : undefined}
              style={!answered ? styles.disabledButton : undefined}
            />
          ) : (
            <PrimaryButton
              label={answered ? (isLast ? '看结果' : '下一题') : '提交'}
              onPress={answered ? next : submitText}
            />
          )}
        </View>
      </PaperScreen>
    );
  }

  if (phase === 'result' && result) {
    const percent = Math.round(result.score * 100);
    return (
      <PaperScreen>
        <View style={styles.sessionBody}>
          <View testID="practice-result" style={styles.resultCard}>
            <Text style={styles.resultTitle}>本局结束</Text>
            <Text testID="practice-score" style={styles.resultScore}>
              答对 {result.correct} / {result.total} 题
            </Text>
            <Text style={styles.resultPercent}>得分 {percent}%</Text>
            {saving ? <Text style={styles.resultNote}>正在保存进度…</Text> : null}
            {saveError ? <Text style={styles.resultError}>{saveError}</Text> : null}
          </View>

          {result.wrong.length > 0 ? (
            <View style={styles.reviewBox}>
              <Text style={styles.reviewTitle}>待复习队列（{result.wrong.length}）</Text>
              {result.wrong.map((item) => (
                <View key={item.id} testID="practice-review-item" style={styles.reviewRow}>
                  <Text style={styles.reviewVi}>{item.answerText}</Text>
                  <Text style={styles.reviewZh}>{item.answerZh}</Text>
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.reviewBox}>
              <Text style={styles.reviewTitle}>全部答对，太棒了！</Text>
              <Text style={styles.reviewEmpty}>答对的卡片已经晋级到下一个复习盒。</Text>
            </View>
          )}

          <View style={styles.resultActions}>
            <PrimaryButton label="去复习" onPress={() => router.push('/(tabs)/review')} />
            <PrimaryButton label="再来一局" tone="teal" onPress={() => startSession(bundle)} />
            <PrimaryButton label="返回练习首页" tone="paper" onPress={goHome} />
          </View>
        </View>
      </PaperScreen>
    );
  }

  return (
    <PaperScreen>
      <Text style={styles.intro}>掌握得怎么样？换个方式检验一下。每局 {PRACTICE_TOTAL} 题，五种题型都会出现。</Text>
      <View style={styles.grid}>
        {kinds.map((kind) => (
          <PressScale
            key={kind.id}
            testID={`practice-kind-card-${kind.id}`}
            accessibilityRole="button"
            onPress={() => startSession(bundle)}
            style={[styles.card, { backgroundColor: kind.tint }]}
          >
            <View style={[styles.iconWrap, { backgroundColor: kind.color }]}><Ionicons name={kind.icon} size={21} color="#fff" /></View>
            <Text style={styles.cardTitle}>{kind.title}</Text>
            <Text style={styles.cardDesc}>{kind.desc}</Text>
            <Text style={[styles.num, { color: kind.color }]}>{kind.id === 'dictation' ? '每局 5 题' : '每局 1～2 题'}</Text>
          </PressScale>
        ))}
      </View>
      <PrimaryButton label="开始一局练习（10 题）" onPress={() => startSession(bundle)} style={styles.start} />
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
  intro: { marginTop: 18, fontFamily: fonts.chinese, fontSize: 13, color: colors.muted, lineHeight: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 15 },
  card: { width: '48.5%', padding: 15, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 19, shadowColor: colors.ink, shadowOffset: { width: 4, height: 4 }, shadowOpacity: 1, shadowRadius: 0 },
  pressed: { transform: [{ translateX: 2 }, { translateY: 2 }], shadowOpacity: 0 },
  iconWrap: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { marginTop: 11, fontFamily: fonts.chineseMedium, fontSize: 15, color: colors.ink },
  cardDesc: { marginTop: 3, fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  num: { marginTop: 9, fontFamily: fonts.chineseMedium, fontSize: 12 },
  start: { marginTop: 18 },
  rule: { marginTop: 24, padding: 15, borderRadius: 17, borderWidth: 2, borderColor: '#D69A23', backgroundColor: '#FFF7D8' },
  ruleTitle: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink },
  ruleText: { marginTop: 5, fontFamily: fonts.chinese, fontSize: 12, color: '#6b5a3a', lineHeight: 19 },
  preview: { marginTop: 26, padding: 16, borderWidth: 2, borderColor: colors.line, borderRadius: 19, backgroundColor: colors.surface },
  previewTitle: { marginBottom: 10, fontFamily: fonts.display, fontSize: 19, color: colors.ink },
  previewEmpty: { paddingVertical: 8, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1.5, borderBottomColor: colors.line },
  previewVi: { flex: 1.4, fontFamily: fonts.vietnameseBold, fontSize: 16, color: colors.ink },
  previewZh: { flex: 2.1, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  sessionBody: { paddingTop: 16, paddingBottom: 48, gap: 16 },
  sessionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  quit: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6 },
  quitText: { fontFamily: fonts.chinese, fontSize: 13, color: colors.muted },
  progress: { fontFamily: fonts.chineseMedium, fontSize: 13, color: colors.ink },
  questionCard: { padding: 18, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 19, backgroundColor: colors.surface, gap: 12 },
  prompt: { fontFamily: fonts.chineseMedium, fontSize: 15, color: colors.ink, lineHeight: 22 },
  audioRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  audioHint: { flex: 1, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  display: { fontFamily: fonts.vietnameseBold, fontSize: 26, color: colors.ink, letterSpacing: 0.5 },
  sub: { fontFamily: fonts.chinese, fontSize: 13, color: colors.muted },
  options: { gap: 10 },
  option: { paddingVertical: 13, paddingHorizontal: 15, borderWidth: 2, borderColor: colors.ink, borderRadius: 14, backgroundColor: colors.surface },
  optionRight: { backgroundColor: colors.greenPale, borderColor: colors.green },
  optionWrong: { backgroundColor: colors.redPale, borderColor: colors.red },
  optionText: { fontFamily: fonts.chinese, fontSize: 14, color: colors.ink },
  input: { borderWidth: 2, borderColor: colors.ink, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontFamily: fonts.vietnamese, fontSize: 18, color: colors.ink, backgroundColor: colors.surface },
  hint: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted, lineHeight: 18 },
  feedback: { padding: 14, borderRadius: 16, borderWidth: 2 },
  feedbackRight: { backgroundColor: colors.greenPale, borderColor: colors.green },
  feedbackWrong: { backgroundColor: colors.redPale, borderColor: colors.red },
  feedbackTitle: { fontFamily: fonts.chineseMedium, fontSize: 15 },
  rightText: { color: colors.green },
  wrongText: { color: colors.red },
  feedbackAnswer: { marginTop: 4, fontFamily: fonts.chinese, fontSize: 13, color: colors.ink },
  disabledButton: { opacity: 0.5 },
  resultCard: { padding: 20, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', gap: 6 },
  resultTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.ink },
  resultScore: { fontFamily: fonts.chineseMedium, fontSize: 18, color: colors.ink },
  resultPercent: { fontFamily: fonts.chinese, fontSize: 14, color: colors.muted },
  resultNote: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  resultError: { fontFamily: fonts.chinese, fontSize: 12, color: colors.red },
  reviewBox: { padding: 16, borderWidth: 2, borderColor: colors.line, borderRadius: 19, backgroundColor: colors.surface },
  reviewTitle: { fontFamily: fonts.chineseMedium, fontSize: 14, color: colors.ink, marginBottom: 8 },
  reviewEmpty: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  reviewRow: { paddingVertical: 8, borderBottomWidth: 1.5, borderBottomColor: colors.line, gap: 2 },
  reviewVi: { fontFamily: fonts.vietnameseBold, fontSize: 15, color: colors.ink },
  reviewZh: { fontFamily: fonts.chinese, fontSize: 12, color: colors.muted },
  resultActions: { gap: 12 },
});
