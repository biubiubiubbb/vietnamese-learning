export type ContentLevel = 'A1' | 'A2';
export type PartOfSpeech = 'n' | 'v' | 'adj' | 'adv' | 'pron' | 'num' | 'clf' | 'prep' | 'conj' | 'part' | 'phrase';
export type ReviewKind = 'vocab' | 'sentence';
export type ReviewGrade = 'again' | 'good';

export interface AccountDto {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface AuthSessionDto {
  accessToken: string;
  refreshToken: string;
  account: AccountDto;
}

export interface VocabDto {
  id: string;
  vi: string;
  zh: string;
  pos: PartOfSpeech;
  hanViet?: string;
  example?: { vi: string; zh: string };
  note?: string;
  tags: string[];
}

export interface SentenceDto {
  id: string;
  lessonId: string;
  order: number;
  vi: string;
  zh: string;
  tag: 'statement' | 'question' | 'negative' | 'request' | 'exclaim';
}

export interface LessonSummaryDto {
  id: string;
  unitId: string;
  order: number;
  title: string;
  goals: string[];
  estimatedMinutes: number;
}

export interface UnitDto {
  id: string;
  level: ContentLevel;
  order: number;
  title: string;
  subtitle: string;
  lessons: LessonSummaryDto[];
}

export interface DialogueLine {
  speaker: string;
  vi: string;
  zh: string;
}

export interface Dialogue {
  id: string;
  title: string;
  lines: DialogueLine[];
}

export interface GrammarPoint {
  id: string;
  title: string;
  explanation: string;
  examples: { vi: string; zh: string }[];
  tips?: string[];
}

export type Exercise =
  | {
      id: string;
      type: 'choice';
      prompt: string;
      audioText?: string;
      options: string[];
      answer: number;
      explain?: string;
    }
  | {
      id: string;
      type: 'fill';
      prompt: string;
      audioText?: string;
      answer: string;
      accept?: string[];
      hint?: string;
      explain?: string;
    };

export type ChunkRole = 'subject' | 'predicate' | 'object' | 'modifier' | 'time' | 'place' | 'particle';

export interface SentenceChunkDto {
  vi: string;
  zh: string;
  role: ChunkRole;
  vocabId?: string;
}

export interface SentenceDetailDto extends SentenceDto {
  chunks: SentenceChunkDto[];
  note?: string;
}

export interface LessonDetailDto {
  id: string;
  unitId: string;
  order: number;
  title: string;
  goals: string[];
  vocabIds: string[];
  grammar: GrammarPoint[];
  dialogues: Dialogue[];
  exercises: Exercise[];
  sentences: SentenceDetailDto[];
}

export interface AlphabetItemDto {
  letter: string;
  name: string;
  ipa: string;
  zhApprox: string;
  note?: string;
}

export interface ToneItemDto {
  name: string;
  mark: string;
  sample: string;
  contour: string;
  zhFeel: string;
  example: { vi: string; zh: string };
}

export interface SoundGroupItemDto {
  sound: string;
  ipa: string;
  zhApprox: string;
  example: { vi: string; zh: string };
  note?: string;
}

export interface SoundGroupDto {
  title: string;
  items: SoundGroupItemDto[];
}

export interface MinimalPairDto {
  pair: string[];
  zh: string[];
  point: string;
}

export interface ToneRuleDto {
  title: string;
  body: string;
  examples?: { vi: string; zh: string }[];
}

export interface PronunciationPayload {
  alphabet: AlphabetItemDto[];
  tones: ToneItemDto[];
  consonantGroups: SoundGroupDto[];
  vowelGroups: SoundGroupDto[];
  minimalPairs: MinimalPairDto[];
  toneRules: ToneRuleDto[];
}

export interface ContentBundleDto {
  units: UnitDto[];
  vocab: VocabDto[];
  sentences: SentenceDto[];
  pronunciation: PronunciationPayload;
}

export interface AudioIndexDto {
  index: Record<string, Record<string, string>>;
}

export interface ReviewCardDto {
  kind: ReviewKind;
  itemId: string;
  box: 1 | 2 | 3 | 4 | 5;
  dueAt: string;
}

export interface LearningProgressDto {
  completedLessonIds: string[];
  scores: Record<string, { correct: number; total: number; submittedAt: string }>;
  reviewCards: ReviewCardDto[];
}

export interface GradeReviewCardRequest {
  grade: ReviewGrade;
}

export interface GradeReviewCardResponse {
  card: ReviewCardDto;
}
