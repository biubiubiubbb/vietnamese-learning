import type {
  AudioIndexDto,
  AuthSessionDto,
  ContentBundleDto,
  LearningProgressDto,
  LessonDetailDto,
  ReviewGrade,
  ReviewKind,
} from '@viet/mobile-contracts';
import { apiRequest } from './client';

export const authApi = {
  login(username: string, password: string) {
    return apiRequest<AuthSessionDto>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  register(username: string, password: string, displayName?: string) {
    return apiRequest<AuthSessionDto>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName }),
    });
  },
};

export const contentApi = {
  bundle() {
    return apiRequest<ContentBundleDto>('/api/v1/content');
  },
  lesson(lessonId: string) {
    return apiRequest<LessonDetailDto>(`/api/v1/content/lessons/${encodeURIComponent(lessonId)}`);
  },
};

export const progressApi = {
  get() {
    return apiRequest<LearningProgressDto>('/api/v1/progress');
  },
  completeLesson(lessonId: string) {
    return apiRequest<{ lessonId: string; completedAt: string }>(
      `/api/v1/progress/lessons/${encodeURIComponent(lessonId)}/complete`,
      { method: 'POST' },
    );
  },
  gradeCard(kind: ReviewKind, itemId: string, grade: ReviewGrade) {
    return apiRequest<{ card: LearningProgressDto['reviewCards'][number] }>(
      `/api/v1/progress/cards/${kind}/${encodeURIComponent(itemId)}/grade`,
      { method: 'POST', body: JSON.stringify({ grade }) },
    );
  },
  reset() {
    return apiRequest<{ ok: true }>('/api/v1/progress', { method: 'DELETE' });
  },
};

export const audioApi = {
  index() {
    return apiRequest<AudioIndexDto>('/api/v1/audio/index');
  },
};
