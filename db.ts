import Dexie, { type EntityTable } from 'dexie';
import { Chapter } from './types';

export interface DictionaryEntry {
  key: string;   // Tiếng Trung (Primary Key)
  value: string; // Tiếng Việt
}

export interface AppSettings {
  id: string;
  contextMemory: string;
}

// Dexie 4 Type Definition Style
export type TranslateDB = Dexie & {
  dictionary: EntityTable<DictionaryEntry, 'key'>;
  settings: EntityTable<AppSettings, 'id'>;
  chapters: EntityTable<Chapter, 'id'>;
};

// Initialize DB with new name
export const db = new Dexie('TranslateAI_DB') as TranslateDB;

// Schema Definition
// Version 1: New clean DB
db.version(1).stores({
  dictionary: 'key',
  settings: 'id',
  chapters: '++id, fileName, index, status' 
});