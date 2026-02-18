import JSZip from "jszip";
import { Chapter } from "../types";

// QUAN TRỌNG: Giới hạn ký tự an toàn cho Gemini 3 Flash.
const TOKEN_LIMIT_CHARS = 4500; 

// Hàm làm sạch chuỗi an toàn cho DB (loại bỏ null bytes)
const sanitizeText = (text: string): string => {
  if (!text) return "";
  // Loại bỏ null bytes và các ký tự điều khiển lạ, giữ lại newline và tab
  return text.replace(/\u0000/g, '').trim();
};

export const parseAndChunkFile = async (file: File): Promise<Omit<Chapter, 'id' | 'status' | 'qtText' | 'aiText'>[]> => {
  const extension = file.name.split('.').pop()?.toLowerCase();

  try {
    if (extension === 'txt' || extension === 'md') {
      const text = await readTextFile(file);
      if (!text.trim()) throw new Error("File text trống.");
      return chunkContent(file.name, "Toàn văn", text, 0);
    } else if (extension === 'epub') {
      return await readEpubFile(file);
    } else {
      throw new Error(`Định dạng không hỗ trợ: .${extension}`);
    }
  } catch (e: any) {
    console.error("Parse Error:", e);
    throw e;
  }
};

const readTextFile = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      let text = e.target?.result as string;
      text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      resolve(sanitizeText(text));
    };
    reader.onerror = (e) => reject(new Error("Không thể đọc file text."));
    reader.readAsText(file);
  });
};

/**
 * Hàm cắt nội dung thông minh
 */
const chunkContent = (fileName: string, title: string, content: string, baseIndex: number): Omit<Chapter, 'id' | 'status' | 'qtText' | 'aiText'>[] => {
  const cleanContent = sanitizeText(content);
  
  if (!cleanContent) return [];

  if (cleanContent.length <= TOKEN_LIMIT_CHARS) {
    return [{
      fileName,
      title,
      index: baseIndex,
      part: 1,
      sourceText: cleanContent
    }];
  }

  const parts: Omit<Chapter, 'id' | 'status' | 'qtText' | 'aiText'>[] = [];
  const paragraphs = cleanContent.split('\n');
  
  let currentChunk = "";
  let partCounter = 1;

  for (const para of paragraphs) {
    if ((currentChunk.length + para.length) > TOKEN_LIMIT_CHARS) {
      if (currentChunk.trim().length > 0) {
        parts.push({
          fileName,
          title: `${title} [Phần ${partCounter}]`,
          index: baseIndex,
          part: partCounter,
          sourceText: currentChunk.trim()
        });
        currentChunk = "";
        partCounter++;
      }

      if (para.length <= TOKEN_LIMIT_CHARS) {
        currentChunk = para + "\n";
      } else {
        let remainingPara = para;
        let safetyLoop = 0; 
        
        while (remainingPara.length > 0 && safetyLoop < 2000) {
           safetyLoop++;
           if (remainingPara.length <= TOKEN_LIMIT_CHARS) {
             currentChunk = remainingPara + "\n";
             break;
           }

           const searchLimit = TOKEN_LIMIT_CHARS;
           const lookBackAmount = Math.floor(TOKEN_LIMIT_CHARS * 0.2); 
           const searchStart = Math.max(0, searchLimit - lookBackAmount);
           const sliceToCheck = remainingPara.slice(searchStart, searchLimit);
           
           const sentenceEndings = ['.', '?', '!', '。', '？', '！', '…', '”', '’', '」', '』'];
           const clauseEndings = [',', ';', ':', '，', '；', '：', '、'];
           const spaces = [' ', '\t'];

           let splitOffset = -1;
           const findLastIndex = (chars: string[]) => Math.max(...chars.map(c => sliceToCheck.lastIndexOf(c)));

           const p1 = findLastIndex(sentenceEndings);
           const p2 = findLastIndex(clauseEndings);
           const p3 = findLastIndex(spaces);

           if (p1 !== -1) splitOffset = p1;
           else if (p2 !== -1) splitOffset = p2;
           else if (p3 !== -1) splitOffset = p3;

           let cutIndex = (splitOffset !== -1) ? (searchStart + splitOffset + 1) : searchLimit;
           if (cutIndex <= 0) cutIndex = searchLimit;

           const chunkText = remainingPara.slice(0, cutIndex);
           parts.push({
              fileName,
              title: `${title} [Phần ${partCounter}]`,
              index: baseIndex,
              part: partCounter,
              sourceText: chunkText.trim()
           });
           
           remainingPara = remainingPara.slice(cutIndex);
           partCounter++;
        }
      }
    } else {
      currentChunk += para + "\n";
    }
  }

  if (currentChunk.trim().length > 0) {
    parts.push({
      fileName,
      title: `${title} [Phần ${partCounter}]`,
      index: baseIndex,
      part: partCounter,
      sourceText: currentChunk.trim()
    });
  }
  return parts;
};

// --- ROBUST HTML TEXT EXTRACTOR ---

const isBlock = (node: Node): boolean => {
  if (node.nodeType !== 1) return false;
  const tagName = (node as Element).tagName.toLowerCase();
  const blockTags = ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'section', 'article', 'br', 'hr', 'tr', 'td'];
  return blockTags.includes(tagName);
};

const recursiveExtract = (node: Node): string => {
  if (node.nodeType === 8 || (node.nodeType === 1 && ['script', 'style', 'svg', 'noscript', 'meta', 'head', 'link', 'object', 'iframe'].includes((node as Element).tagName.toLowerCase()))) {
    return "";
  }
  
  if (node.nodeType === 3) return node.nodeValue || "";
  
  if (node.nodeType === 1) {
    const tagName = (node as Element).tagName.toLowerCase();
    if (tagName === 'br') return "\n";
    
    let text = "";
    node.childNodes.forEach(child => { text += recursiveExtract(child); });
    
    if (isBlock(node)) return "\n" + text.trim() + "\n";
    return text;
  }
  return "";
};

const stripHtmlRegex = (html: string): string => {
  let text = html.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gim, "")
                 .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gim, "");
  text = text.replace(/<br\s*\/?>/gi, "\n")
             .replace(/<\/(p|div|h\d|li|tr)>/gi, "\n");
  text = text.replace(/<[^>]+>/g, "");
  text = text.replace(/&nbsp;/g, " ")
             .replace(/&lt;/g, "<")
             .replace(/&gt;/g, ">")
             .replace(/&amp;/g, "&")
             .replace(/&quot;/g, '"')
             .replace(/&apos;/g, "'");
  return text.trim();
};

const extractTextFromHtml = (htmlContent: string): string => {
  let text = "";
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlContent, "text/html");
    if (doc.body) text = recursiveExtract(doc.body);
  } catch (e) {
    text = stripHtmlRegex(htmlContent);
  }

  if (!text) text = stripHtmlRegex(htmlContent);

  return text.split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .join('\n');
};

// --- EPUB PARSER ---

const resolvePath = (baseDir: string, relativePath: string): string => {
  if (!baseDir) return relativePath;
  const stack = baseDir.split('/').filter(p => p.length > 0);
  const parts = relativePath.split('/');
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
};

export const readEpubFile = async (file: File): Promise<Omit<Chapter, 'id' | 'status' | 'qtText' | 'aiText'>[]> => {
  console.log("Starting EPUB parse...");
  const zip = new JSZip(); // Assuming default export works or is handled by esm.sh
  let content;
  try {
     content = await zip.loadAsync(file);
  } catch (e) {
     throw new Error("Không thể giải nén file EPUB. File lỗi hoặc sai định dạng.");
  }

  let chapters: Omit<Chapter, 'id' | 'status' | 'qtText' | 'aiText'>[] = [];
  const parser = new DOMParser();

  // 1. Standard OPF
  try {
    const containerXml = await content.file("META-INF/container.xml")?.async("string");
    if (containerXml) {
      const containerDoc = parser.parseFromString(containerXml, "text/xml");
      const rootfiles = containerDoc.getElementsByTagName("rootfile");
      if (rootfiles.length > 0) {
        const opfPath = rootfiles[0].getAttribute("full-path");
        if (opfPath) {
          const opfContent = await content.file(opfPath)?.async("string");
          if (opfContent) {
            const opfDoc = parser.parseFromString(opfContent, "text/xml");
            const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/')) : '';
            const manifestMap = new Map<string, string>();
            const items = opfDoc.getElementsByTagName("item");
            for (let i = 0; i < items.length; i++) {
              const id = items[i].getAttribute("id");
              const href = items[i].getAttribute("href");
              if (id && href) manifestMap.set(id, decodeURIComponent(href));
            }

            const itemrefs = opfDoc.getElementsByTagName("itemref");
            let globalIndex = 0;

            for (let i = 0; i < itemrefs.length; i++) {
              const idref = itemrefs[i].getAttribute("idref");
              if (!idref) continue;
              const href = manifestMap.get(idref);
              if (!href) continue;

              let fileKey = resolvePath(opfDir, href);
              let fileInZip = content.file(fileKey);
              if (!fileInZip) fileInZip = content.file(href);
              if (!fileInZip) { 
                 const regex = new RegExp(`^${fileKey}$`, 'i');
                 const found = content.file(regex);
                 if (found.length > 0) fileInZip = found[0];
              }

              if (fileInZip) {
                const htmlContent = await fileInZip.async("string");
                const rawText = extractTextFromHtml(htmlContent);
                const tMatch = htmlContent.match(/<title[^>]*>(.*?)<\/title>/i) || htmlContent.match(/<h[1-2][^>]*>(.*?)<\/h[1-2]>/i);
                let title = tMatch ? stripHtmlRegex(tMatch[1]) : `Chương ${globalIndex + 1}`;
                if (title.length > 100 || !title.trim()) title = `Chương ${globalIndex + 1}`;

                if (rawText.length > 20) { 
                  chapters.push(...chunkContent(file.name, title, rawText, globalIndex));
                  globalIndex++;
                }
              }
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn("OPF parsing skipped:", err);
  }

  // 2. Fallback
  if (chapters.length === 0) {
    console.log("Using Fallback Scan");
    const htmlFiles: {name: string, obj: JSZip.JSZipObject}[] = [];
    const ignorePatterns = ['cover', 'nav', 'style', 'toc', 'menu', 'copyright', 'license', 'advert', 'image', 'img', 'css'];

    content.forEach((relativePath, file) => {
      const lowerName = relativePath.toLowerCase();
      if (!file.dir && /\.(xhtml|html|htm)$/i.test(lowerName)) {
        if (!ignorePatterns.some(p => lowerName.includes(p))) {
          htmlFiles.push({ name: relativePath, obj: file });
        }
      }
    });

    htmlFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    let globalIndex = 0;
    for (const item of htmlFiles) {
       const htmlContent = await item.obj.async("string");
       const rawText = extractTextFromHtml(htmlContent);
       
       if (rawText.length > 50) {
          const tMatch = htmlContent.match(/<title[^>]*>(.*?)<\/title>/i) || htmlContent.match(/<h[1-2][^>]*>(.*?)<\/h[1-2]>/i);
          let title = tMatch ? stripHtmlRegex(tMatch[1]) : `File ${item.name}`;
          title = title.replace(/[\r\n]+/g, ' ').trim();
          if (title.length > 100) title = title.substring(0, 97) + "...";
          if (!title) title = `Chương ${globalIndex + 1}`;

          chapters.push(...chunkContent(file.name, title, rawText, globalIndex));
          globalIndex++;
       }
    }
  }

  console.log(`Parsed ${chapters.length} chapters/chunks.`);
  return chapters;
};