import { db, DictionaryEntry } from '../db';

/**
 * Quick Trans Engine (Client-side)
 * Implements Forward Maximum Matching algorithm.
 */

const EMBEDDED_DICT: Record<string, string> = {
  "我": "ta", "你": "ngươi", "她": "nàng", "他": "hắn", "的": "của", "了": "rồi",
  "是": "là", "不": "không", "在": "tại", "说": "nói", "姐姐": "tỷ tỷ", "妹妹": "muội muội",
  "道": "nói", "想": "nghĩ", "看": "nhìn", "微笑": "mỉm cười", "喜欢": "thích",
  "什么": "cái gì", "但是": "nhưng mà", "因为": "bởi vì", "所以": "cho nên",
  "已经": "đã", "正在": "đang", "开始": "bắt đầu", "结束": "kết thúc",
  "知道": "biết", "一切": "hết thảy", "眼神": "ánh mắt", "温柔": "dịu dàng",
};

export class QTEngine {
  private dictionary: Map<string, string>;
  private maxLen: number;
  public isReady: boolean = false;

  constructor() {
    this.dictionary = new Map(Object.entries(EMBEDDED_DICT));
    this.maxLen = 2;
    this.updateMaxLen();
  }

  /**
   * Initialize engine by loading data from IndexedDB
   */
  public async init() {
    try {
      const count = await db.dictionary.count();
      if (count > 0) {
        console.log(`QT Engine: Loading ${count} words from database...`);
        // Load all entries into memory Map for fast lookup
        const entries = await db.dictionary.toArray();
        for (const entry of entries) {
          this.dictionary.set(entry.key, entry.value);
        }
        this.updateMaxLen();
        console.log(`QT Engine: Database loaded. Max len: ${this.maxLen}`);
      } else {
        console.log("QT Engine: Database empty, using embedded dictionary.");
      }
      this.isReady = true;
    } catch (error) {
      console.error("QT Engine Init Failed:", error);
      this.isReady = true; // Fallback to embedded
    }
  }

  public getSize(): number {
    return this.dictionary.size;
  }

  private updateMaxLen() {
    let max = 0;
    // We iterate the map to find max length. 
    // For very large dictionaries, this is done once at startup.
    for (const key of this.dictionary.keys()) {
      if (key.length > max) max = key.length;
    }
    this.maxLen = max;
  }

  /**
   * Load dictionary from text content (Vietphrase format: Chinese=Vietnamese)
   * And persist to IndexedDB
   */
  public async loadDictionary(content: string) {
    const lines = content.split(/\r?\n/);
    const bulkData: DictionaryEntry[] = [];
    
    // 1. Update In-Memory Map
    for (const line of lines) {
      if (!line.includes('=')) continue;
      const [key, val] = line.split('=', 2);
      if (key && val) {
        const k = key.trim();
        const v = val.trim();
        if (k) {
          this.dictionary.set(k, v);
          bulkData.push({ key: k, value: v });
        }
      }
    }
    this.updateMaxLen();

    // 2. Persist to Database (Async)
    if (bulkData.length > 0) {
      try {
        await db.dictionary.clear(); // Option: Clear old dict or merge? Let's clear for now to avoid conflicts
        await db.dictionary.bulkPut(bulkData);
        console.log(`QT Engine: Saved ${bulkData.length} words to DB.`);
      } catch (e) {
        console.error("Failed to save to DB:", e);
      }
    }

    return bulkData.length;
  }

  /**
   * Forward Maximum Matching Algorithm
   * (Runs synchronously using in-memory Map for speed)
   */
  public translate(text: string): string {
    if (!text) return "";
    
    let result = "";
    let i = 0;
    const n = text.length;

    while (i < n) {
      let matched = false;
      // Look ahead from maxLen down to 1
      const limit = Math.min(n - i, this.maxLen);

      for (let len = limit; len > 0; len--) {
        const sub = text.substring(i, i + len);
        if (this.dictionary.has(sub)) {
          result += " " + this.dictionary.get(sub) + " "; 
          i += len;
          matched = true;
          break;
        }
      }

      if (!matched) {
        result += text[i];
        i++;
      }
    }

    return result.replace(/\s+/g, ' ').trim();
  }
}

export const qtEngine = new QTEngine();
