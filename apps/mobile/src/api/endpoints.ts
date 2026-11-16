import type {
  AudioIndexDto,
  AuthSessionDto,
  ContentBundleDto,
  LearningProgressDto,
  LessonDetailDto,
  ReviewGrade,
  ReviewKind,
  UnitDto,
  VocabDto,
} from '@viet/mobile-contracts';
import { apiRequest } from './client';

export type VocabularyQuery = { q?: string; tags?: string[] };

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
  logout(refreshToken: string) {
    return apiRequest<{ ok: true }>('/api/v1/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },
  me() {
    return apiRequest<{ account: AuthSessionDto['account'] }>('/api/v1/auth/me');
  },
};

export const contentApi = {
  bundle() {
    return apiRequest<ContentBundleDto>('/api/v1/content');
  },
  unit(unitId: string) {
    return apiRequest<UnitDto>(`/api/v1/content/units/${encodeURIComponent(unitId)}`);
  },
  lesson(lessonId: string) {
    return apiRequest<LessonDetailDto>(`/api/v1/content/lessons/${encodeURIComponent(lessonId)}`);
  },
  vocabulary({ q, tags }: VocabularyQuery = {}) {
    const params: string[] = [];
    if (q?.trim()) params.push(`q=${encodeURIComponent(q.trim())}`);
    if (tags?.length) params.push(`tags=${encodeURIComponent(tags.join(','))}`);
    const query = params.length ? `?${params.join('&')}` : '';
    return apiRequest<VocabDto[]>(`/api/v1/vocabulary${query}`);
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
  saveScore(lessonId: string, correct: number, total: number) {
    return apiRequest<{ lessonId: string; correct: number; total: number; submittedAt: string }>(
      `/api/v1/progress/lessons/${encodeURIComponent(lessonId)}/score`,
      { method: 'PUT', body: JSON.stringify({ correct, total }) },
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
