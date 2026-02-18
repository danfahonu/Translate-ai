
export interface TranslationRequest {
  chapterContent: string;
  qtDraft: string;
  contextMemory: string;
  previousChunkText?: string; // New: 2000 chars of preceding context
  model?: string; // New: Allow selecting model
}

export interface TranslationResponse {
  translated_text: string;
  context_update: string;
  character_check: string;
}

export enum AppStatus {
  IDLE = 'IDLE',
  TRANSLATING = 'TRANSLATING',
  SUCCESS = 'SUCCESS',
  ERROR = 'ERROR',
  PAUSED = 'PAUSED'
}

export type ChapterStatus = 'pending' | 'translating' | 'done' | 'error';

export interface Chapter {
  id?: number;
  fileName: string;
  title: string;
  index: number; // Order in book
  part: number; // For chunked chapters (1, 2, 3...)
  sourceText: string;
  qtText: string;
  aiText: string;
  status: ChapterStatus;
  contextUsed?: string; // Snapshot of context used for this chapter
  errorMessage?: string;
}