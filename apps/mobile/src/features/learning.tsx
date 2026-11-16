import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type {
  AudioIndexDto,
  ContentBundleDto,
  LearningProgressDto,
  ReviewCardDto,
  ReviewGrade,
  ReviewKind,
} from '@viet/mobile-contracts';
import { gradeReviewCard } from '@viet/mobile-contracts/leitner';
import { audioApi, contentApi, progressApi } from '@/api/endpoints';
import { useSession } from './session';

export type LearningStatus = 'idle' | 'loading' | 'ready' | 'error';

type Learning = {
  status: LearningStatus;
  bundle: ContentBundleDto | null;
  progress: LearningProgressDto | null;
  audioIndex: AudioIndexDto['index'] | null;
  error: string | null;
  reload: () => Promise<void>;
  completeLesson: (lessonId: string) => Promise<void>;
  saveScore: (lessonId: string, correct: number, total: number) => Promise<void>;
  gradeCard: (kind: ReviewKind, itemId: string, grade: ReviewGrade) => Promise<void>;
  resetProgress: () => Promise<void>;
  refreshProgress: () => Promise<void>;
  unitProgress: (unitId: string) => number;
  dueReviewCards: () => ReviewCardDto[];
};

const LearningContext = createContext<Learning | null>(null);

function emptyProgress(): LearningProgressDto {
  return { completedLessonIds: [], scores: {}, reviewCards: [] };
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function LearningProvider({ children }: PropsWithChildren) {
  const { status: sessionStatus } = useSession();
  const [status, setStatus] = useState<LearningStatus>('idle');
  const [bundle, setBundle] = useState<ContentBundleDto | null>(null);
  const [progress, setProgress] = useState<LearningProgressDto | null>(null);
  const [audioIndex, setAudioIndex] = useState<AudioIndexDto['index'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 用自增序号丢弃过期请求的结果（快速切换账号/重载时）。
  const requestId = useRef(0);

  const load = useCallback(async () => {
    if (sessionStatus !== 'signed-in') return;
    const current = ++requestId.current;
    setStatus('loading');
    setError(null);
    try {
      const [nextBundle, nextProgress, nextAudio] = await Promise.all([
        contentApi.bundle(),
        progressApi.get(),
        audioApi.index(),
      ]);
      if (current !== requestId.current) return;
      setBundle(nextBundle);
      setProgress(nextProgress);
      setAudioIndex(nextAudio.index);
      setStatus('ready');
    } catch (loadError) {
      if (current !== requestId.current) return;
      setStatus('error');
      setError(messageOf(loadError, '内容加载失败，请稍后重试'));
    }
  }, [sessionStatus]);

  useEffect(() => {
    if (sessionStatus === 'signed-in') {
      void load();
      return;
    }
    if (sessionStatus === 'signed-out') {
      requestId.current += 1;
      setStatus('idle');
      setBundle(null);
      setProgress(null);
      setAudioIndex(null);
      setError(null);
    }
  }, [sessionStatus, load]);

  const completeLesson = useCallback(async (lessonId: string) => {
    await progressApi.completeLesson(lessonId);
    setProgress((previous) => {
      const base = previous ?? emptyProgress();
      if (base.completedLessonIds.includes(lessonId)) return base;
      return { ...base, completedLessonIds: [...base.completedLessonIds, lessonId] };
    });
  }, []);

  const saveScore = useCallback(async (lessonId: string, correct: number, total: number) => {
    const score = await progressApi.saveScore(lessonId, correct, total);
    setProgress((previous) => {
      const base = previous ?? emptyProgress();
      return {
        ...base,
        scores: {
          ...base.scores,
          [lessonId]: { correct: score.correct, total: score.total, submittedAt: score.submittedAt },
        },
      };
    });
  }, []);

  const gradeCard = useCallback(
    async (kind: ReviewKind, itemId: string, grade: ReviewGrade) => {
      const snapshot = progress?.reviewCards.find((card) => card.kind === kind && card.itemId === itemId);
      // 先乐观更新，失败时回滚到调用前的盒子状态。
      const optimistic = gradeReviewCard(snapshot, kind, itemId, grade);
      setProgress((previous) => {
        const base = previous ?? emptyProgress();
        return {
          ...base,
          reviewCards: [
            ...base.reviewCards.filter((card) => !(card.kind === kind && card.itemId === itemId)),
            optimistic,
          ],
        };
      });
      try {
        const { card } = await progressApi.gradeCard(kind, itemId, grade);
        setProgress((previous) => {
          const base = previous ?? emptyProgress();
          return {
            ...base,
            reviewCards: [
              ...base.reviewCards.filter((item) => !(item.kind === kind && item.itemId === itemId)),
              card,
            ],
          };
        });
      } catch (gradeError) {
        setProgress((previous) => {
          const base = previous ?? emptyProgress();
          const others = base.reviewCards.filter(
            (card) => !(card.kind === kind && card.itemId === itemId),
          );
          return { ...base, reviewCards: snapshot ? [...others, snapshot] : others };
        });
        throw gradeError;
      }
    },
    [progress],
  );

  const resetProgress = useCallback(async () => {
    await progressApi.reset();
    setProgress(emptyProgress());
  }, []);

  const refreshProgress = useCallback(async () => {
    const nextProgress = await progressApi.get();
    setProgress(nextProgress);
  }, []);

  const unitProgress = useCallback(
    (unitId: string) => {
      const unit = bundle?.units.find((item) => item.id === unitId);
      if (!unit || unit.lessons.length === 0) return 0;
      const completed = new Set(progress?.completedLessonIds ?? []);
      const done = unit.lessons.filter((lesson) => completed.has(lesson.id)).length;
      return Math.round((done / unit.lessons.length) * 100);
    },
    [bundle, progress],
  );

  const dueReviewCards = useCallback(() => {
    const now = Date.now();
    return (progress?.reviewCards ?? []).filter((card) => new Date(card.dueAt).getTime() <= now);
  }, [progress]);

  return (
    <LearningContext.Provider
      value={{
        status,
        bundle,
        progress,
        audioIndex,
        error,
        reload: load,
        completeLesson,
        saveScore,
        gradeCard,
        resetProgress,
        refreshProgress,
        unitProgress,
        dueReviewCards,
      }}
    >
      {children}
    </LearningContext.Provider>
  );
}

export function useLearning() {
  const learning = useContext(LearningContext);
  if (!learning) throw new Error('useLearning 必须在 LearningProvider 内使用');
  return learning;
}
