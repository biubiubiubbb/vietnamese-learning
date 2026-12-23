import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PressScale } from '@/components/PressScale';
import type { ReviewGrade, ReviewKind } from '@viet/mobile-contracts';
import { orderReviewItems } from '@viet/mobile-contracts/leitner';
import { AudioButton } from '@/components/AudioButton';
import { ConfirmDialog, useConfirmDialog } from '@/components/ConfirmDialog';
import { PaperScreen } from '@/components/PaperScreen';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { useLearning } from '@/features/learning';
import { colors, fonts } from '@/theme';

const SENTENCE_TAGS: Record<string, string> = {
  statement: '陈述句',
  question: '疑问句',
  negative: '否定句',
  request: '请求句',
  exclaim: '感叹句',
};

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function ReviewPage() {
  const { status, bundle, progress, error, reload, gradeCard } = useLearning();
  const [mode, setMode] = useState<ReviewKind>('vocab');
  const [queue, setQueue] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [grading, setGrading] = useState(false);
  const dialog = useConfirmDialog();

  const items = mode === 'vocab' ? bundle?.vocab ?? [] : bundle?.sentences ?? [];
  const itemIds = items.map((item) => item.id);
  const cardsOfMode = (progress?.reviewCards ?? []).filter((card) => card.kind === mode);
  // 到期卡在前、没学过的在后，一次最多复习 20 张。
  const orderedIds = orderReviewItems(cardsOfMode, itemIds).slice(0, 20);

  // 进入页面或切换模式时冻结本轮顺序，避免评分后卡片重新排序导致跳卡。
  useEffect(() => {
    if (queue === null && status === 'ready') setQueue(orderedIds);
  }, [queue, orderedIds, status]);

  if (status === 'loading' || status === 'idle') {
    return <LoadingView message="正在整理复习卡片…" />;
  }
  if (status === 'error') {
    return <ErrorView message={error ?? undefined} onRetry={() => void reload()} />;
  }
  if (!bundle || !progress) {
    return <LoadingView message="正在整理复习卡片…" />;
  }
  if (queue === null) {
    return <LoadingView message="正在挑选这一轮的卡片…" />;
  }

  const ids = queue ?? [];
  const currentId = ids[index];
  const currentItem = currentId ? items.find((item) => item.id === currentId) : undefined;
  const cardsLeft = ids.length - index;

  const changeMode = (next: ReviewKind) => {
    if (next === mode) return;
    setMode(next);
    setQueue(null);
    setIndex(0);
    setFlipped(false);
  };

  const restart = () => {
    setQueue(itemIds.slice(0, 20));
    setIndex(0);
    setFlipped(false);
  };

  const grade = async (value: ReviewGrade) => {
    if (!currentId || grading) return;
    setGrading(true);
    try {
      await gradeCard(mode, currentId, value);
      setFlipped(false);
      setIndex((current) => current + 1);
    } catch (gradeError) {
      dialog.open({
        title: '评分没同步',
        message: messageOf(gradeError, '网络不稳定，请再试一次。'),
        buttons: [{ text: '知道了', tone: 'primary' }],
      });
    } finally {
      setGrading(false);
    }
  };

  const header = (
    <View style={styles.switcher}>
      {(['vocab', 'sentence'] as const).map((kind) => {
        const active = kind === mode;
        return (
          <Pressable
            key={kind}
            onPress={() => changeMode(kind)}
            style={[styles.switchItem, active && styles.switchItemActive]}
          >
            <Text style={[styles.switchText, active && styles.switchTextActive]}>
              {kind === 'vocab' ? '词汇' : '句子'}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  if (!currentItem) {
    const nothingToReview = itemIds.length === 0;
    return (
      <PaperScreen>
        {header}
        <View style={styles.done}>
          <View style={styles.doneStamp}><Text style={styles.doneStampText}>{nothingToReview ? '空空的' : '完成！'}</Text></View>
          <Text style={styles.doneTitle}>
            {nothingToReview ? '还没有可复习的卡片' : '今日复习全部完成'}
          </Text>
          <Text style={styles.doneSub}>
            {nothingToReview ? '先去学一节课，词和句子就会来这里排队。' : '卡片已同步到云端，明天见。'}
          </Text>
          {nothingToReview ? null : (
            <PrimaryButton label="再复习一轮" tone="teal" style={{ marginTop: 22 }} onPress={restart} />
          )}
        </View>
        <ConfirmDialog dialog={dialog.dialog} onClose={dialog.close} />
      </PaperScreen>
    );
  }

  const sentenceOfCard = mode === 'sentence'
    ? bundle.sentences.find((sentence) => sentence.id === currentItem.id)
    : undefined;
  const note = mode === 'vocab'
    ? bundle.vocab.find((vocab) => vocab.id === currentItem.id)?.note ?? '核心词汇'
    : `课文句子 · ${SENTENCE_TAGS[sentenceOfCard?.tag ?? ''] ?? '本课重点'}`;

  return (
    <PaperScreen>
      {header}
      <View style={styles.top}>
        <Text style={styles.count}>剩 {cardsLeft} 张</Text>
        <View style={styles.pips}>
          {ids.map((id, i) => <View key={id} style={[styles.pip, i <= index && styles.pipDone]} />)}
        </View>
      </View>

      {flipped ? (
        <PressScale style={styles.card} onPress={() => setFlipped(false)}>
          <Text style={styles.kindTag}>释义</Text>
          <Text style={styles.flipVi}>{currentItem.vi}</Text>
          <View style={styles.zhBox}><Text style={styles.flipZh}>{currentItem.zh}</Text></View>
          <Text style={styles.flipNote}>{note}</Text>
          <View style={styles.audioRow}><AudioButton compact text={currentItem.vi} /><Text style={styles.audioHint}>播放标准发音</Text></View>
        </PressScale>
      ) : (
        <PressScale style={styles.card} onPress={() => setFlipped(true)} accessibilityRole="button" accessibilityLabel="回想中文意思，点卡片翻面">
          <View style={styles.dots} />
          <Text style={styles.kindTag}>{mode === 'vocab' ? '词汇' : '句子'}</Text>
          <Text style={styles.frontVi}>{currentItem.vi}</Text>
          <View style={styles.audioRow}><AudioButton compact text={currentItem.vi} /><Text style={styles.audioHint}>播放标准发音</Text></View>
          <Text style={styles.flipHint}>回想中文意思，点卡片翻面</Text>
        </PressScale>
      )}

      <Text style={styles.answerLabel}>记得住吗？</Text>
      <View style={styles.actions}>
        <PrimaryButton label="忘了 · 再来" tone="paper" style={styles.forgot} disabled={grading} onPress={() => void grade('again')} />
        <PrimaryButton label="记住了" style={styles.remember} disabled={grading} onPress={() => void grade('good')} />
      </View>
      <Text style={styles.boxHint}>间隔复习：1 天、2 天、4 天、7 天、15 天</Text>
      <ConfirmDialog dialog={dialog.dialog} onClose={dialog.close} />
    </PaperScreen>
  );
}

const styles = StyleSheet.create({
  switcher: { flexDirection: 'row', alignSelf: 'flex-start', marginTop: 16, padding: 3, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.surface },
  switchItem: { paddingHorizontal: 20, paddingVertical: 6, borderRadius: 999 },
  switchItemActive: { backgroundColor: colors.orange },
  switchText: { fontFamily: fonts.chineseMedium, fontSize: 13, color: colors.ink },
  switchTextActive: { color: '#FFFFFF' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  count: { fontFamily: fonts.chineseMedium, fontSize: 13, color: colors.muted },
  pips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1, marginLeft: 12 },
  pip: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.paperDeep },
  pipDone: { backgroundColor: colors.orange },
  card: { marginTop: 15, minHeight: 290, padding: 22, borderWidth: 3, borderColor: colors.ink, borderRadius: 24, backgroundColor: colors.surface, shadowColor: colors.ink, shadowOffset: { width: 6, height: 6 }, shadowOpacity: 1, shadowRadius: 0, alignItems: 'center', justifyContent: 'center' },
  dots: { position: 'absolute', top: 10, left: 12, flexDirection: 'row', gap: 5 },
  kindTag: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.yellowPale, fontFamily: fonts.chineseMedium, fontSize: 11, color: colors.ink, overflow: 'hidden' },
  frontVi: { marginTop: 21, fontFamily: fonts.vietnameseBold, fontSize: 38, color: colors.ink, textAlign: 'center' },
  flipVi: { fontFamily: fonts.vietnameseBold, fontSize: 30, color: colors.ink, textAlign: 'center' },
  zhBox: { marginTop: 16, padding: 12, borderRadius: 13, borderWidth: 2, borderColor: colors.teal, backgroundColor: colors.tealPale, width: '100%', alignItems: 'center' },
  flipZh: { fontFamily: fonts.chineseMedium, fontSize: 19, color: colors.ink, textAlign: 'center' },
  flipNote: { marginTop: 13, fontFamily: fonts.chinese, fontSize: 12, color: colors.muted, textAlign: 'center' },
  audioRow: { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 9 },
  audioHint: { fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  flipHint: { position: 'absolute', bottom: 14, fontFamily: fonts.chinese, fontSize: 11, color: colors.muted },
  answerLabel: { marginTop: 25, fontFamily: fonts.display, fontSize: 20, color: colors.ink },
  actions: { flexDirection: 'row', gap: 12, marginTop: 13 },
  forgot: { flex: 1 },
  remember: { flex: 1.15 },
  boxHint: { marginTop: 16, fontFamily: fonts.chinese, fontSize: 11, color: colors.muted, lineHeight: 19, textAlign: 'center' },
  done: { alignItems: 'center', marginTop: 60 },
  doneStamp: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 12, borderWidth: 2.5, borderColor: colors.orange, backgroundColor: colors.surface, transform: [{ rotate: '-5deg' }], shadowColor: colors.orangeDeep, shadowOffset: { width: 3, height: 3 }, shadowOpacity: 0.5, shadowRadius: 0 },
  doneStampText: { fontFamily: fonts.display, fontSize: 22, color: colors.orangeDeep },
  doneTitle: { marginTop: 25, fontFamily: fonts.display, fontSize: 27, color: colors.ink, textAlign: 'center' },
  doneSub: { marginTop: 8, fontFamily: fonts.chinese, fontSize: 13, color: colors.muted, textAlign: 'center' },
});
