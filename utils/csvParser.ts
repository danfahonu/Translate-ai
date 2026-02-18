import { Chapter } from "../types";

/**
 * Đọc nội dung file với khả năng tự động nhận diện encoding (UTF-8 hoặc UTF-16LE)
 * Excel thường lưu Unicode CSV dưới dạng UTF-16LE có BOM.
 */
const readFileContent = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      // Check BOM for UTF-16LE (FF FE)
      const buffer = e.target?.result as ArrayBuffer;
      const view = new DataView(buffer);
      let encoding = 'utf-8';
      
      if (buffer.byteLength >= 2) {
        const bom = view.getUint16(0, true); // little-endian read
        if (bom === 0xFEFF) {
          encoding = 'utf-16le';
        }
      }

      // Đọc lại dưới dạng text với encoding phát hiện được
      const textReader = new FileReader();
      textReader.onload = (ev) => resolve(ev.target?.result as string);
      textReader.onerror = () => reject(new Error("Lỗi đọc nội dung file."));
      textReader.readAsText(file, encoding);
    };
    reader.onerror = () => reject(new Error("Lỗi đọc file raw."));
    reader.readAsArrayBuffer(file);
  });
};

/**
 * Tự động phát hiện dấu phân cách (comma, semicolon, tab)
 */
const detectDelimiter = (text: string): string => {
  // Lấy mẫu 3 dòng đầu
  const lines = text.split(/\r?\n/).slice(0, 3).join('\n');
  const commaCount = (lines.match(/,/g) || []).length;
  const semiCount = (lines.match(/;/g) || []).length;
  const tabCount = (lines.match(/\t/g) || []).length;

  if (tabCount > commaCount && tabCount > semiCount) return '\t';
  if (semiCount > commaCount) return ';';
  return ',';
};

/**
 * Phân tích dòng CSV chuẩn RFC 4180
 */
const parseCSV = (text: string): string[][] => {
  const delimiter = detectDelimiter(text);
  console.log(`CSV Parser: Detected delimiter '${delimiter === '\t' ? 'TAB' : delimiter}'`);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;
  
  // Clean BOM if present (UTF-8 BOM EF BB BF read as string might leave char 0xFEFF)
  if (text.charCodeAt(0) === 0xFEFF) {
    text = text.slice(1);
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentCell += '"';
          i++; 
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === delimiter) {
        currentRow.push(currentCell);
        currentCell = "";
      } else if (char === '\n' || (char === '\r' && nextChar === '\n')) {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
        if (char === '\r') i++;
      } else if (char === '\r') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
      } else {
        currentCell += char;
      }
    }
  }

  if (currentCell || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
};

export const parseCsvToChapters = async (file: File): Promise<Chapter[]> => {
  // 1. Read file with encoding detection
  const text = await readFileContent(file);
  
  // 2. Parse CSV
  const rows = parseCSV(text);

  if (rows.length < 2) {
    throw new Error("File CSV không hợp lệ hoặc quá ngắn (ít hơn 2 dòng).");
  }

  // 3. Header Analysis
  const cleanHeader = (h: string) => h?.toLowerCase().trim().replace(/^"|"$/g, '') || '';
  const header = rows[0].map(cleanHeader);
  console.log("CSV Header found:", header);

  let titleIdx = header.findIndex(h => h.includes('title') || h.includes('tiêu đề') || h.includes('tên'));
  let partIdx = header.findIndex(h => h.includes('part') || h.includes('phần'));
  let sourceIdx = header.findIndex(h => h.includes('source') || h.includes('chinese') || h.includes('trung'));
  let qtIdx = header.findIndex(h => h.includes('quick') || h.includes('qt') || h.includes('draft'));
  let aiIdx = header.findIndex(h => h.includes('ai result') || h.includes('vietnamese') || h.includes('việt'));

  // Fallback: Nếu không tìm thấy cột bằng tên, thử dùng vị trí mặc định của file export
  // Default: ID(0), Title(1), Part(2), Source(3), QT(4), AI(5)
  if (sourceIdx === -1 && rows[0].length >= 4) {
     console.warn("Không tìm thấy header 'Source'. Thử dùng vị trí mặc định (Cột 4).");
     sourceIdx = 3; 
  }
  if (aiIdx === -1 && rows[0].length >= 6) {
     console.warn("Không tìm thấy header 'AI Result'. Thử dùng vị trí mặc định (Cột 6).");
     aiIdx = 5;
  }

  if (sourceIdx === -1 || aiIdx === -1) {
     throw new Error(`Không xác định được cấu trúc file.\nHeader đọc được: ${header.join(', ')}\n\nHãy đảm bảo file có cột 'Source Text' và 'AI Result'.`);
  }

  const chapters: Chapter[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.length < 2) continue; 

    const getCell = (idx: number) => {
       if (idx === -1 || idx >= row.length) return "";
       return row[idx]?.trim() || "";
    };

    const aiText = getCell(aiIdx);
    const sourceText = getCell(sourceIdx);
    
    // Nếu source text rỗng, bỏ qua
    if (!sourceText) continue;

    // Logic xác định trạng thái
    const isDone = aiText.length > 10;

    chapters.push({
      fileName: file.name,
      title: getCell(titleIdx) || `Chương ${i}`,
      index: i - 1,
      part: parseInt(getCell(partIdx)) || 1,
      sourceText: sourceText,
      qtText: getCell(qtIdx),
      aiText: aiText,
      status: isDone ? 'done' : 'pending',
    });
  }

  if (chapters.length === 0) {
    throw new Error("Không đọc được chương nào từ file. Kiểm tra lại format.");
  }

  return chapters;
};
