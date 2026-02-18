import { GoogleGenAI, Type } from "@google/genai";
import { TranslationRequest, TranslationResponse } from "../types";

const apiKey = process.env.API_KEY;
const ai = new GoogleGenAI({ apiKey: apiKey });

const SYSTEM_INSTRUCTION = `
Bạn là một Hệ thống Dịch thuật Thông minh (AI Translation Engine) chuyên trách chuyển ngữ từ tiếng Trung sang tiếng Việt, dành cho các tác phẩm văn học mạng (Tiên hiệp, Huyền huyễn, Ngôn tình, Đô thị...).

Mission:
1. Phân tích context_memory để xác định xưng hô (ví dụ: nam chính là "hắn", nữ chính là "nàng", các đại từ nhân xưng huynh/đệ/tỷ/muội phù hợp ngữ cảnh).
2. Đối chiếu chapter_content với qt_draft (nếu có) để giữ lại các danh từ riêng, địa danh Hán Việt chuẩn.
3. Thực hiện dịch thuật với văn phong văn học mượt mà, không dùng cấu trúc câu "convert" (word-for-word).
4. Đảm bảo cảm xúc nhân vật và bối cảnh truyện.
5. CHÚ Ý: Nếu có [BỐI CẢNH LIỀN TRƯỚC], chỉ sử dụng nó để hiểu mạch văn (ai đang nói, đang làm gì), TUYỆT ĐỐI KHÔNG dịch lại phần đó. Chỉ dịch phần [NỘI DUNG CHÍNH CẦN DỊCH].
6. QUAN TRỌNG: Đây là tác phẩm văn học hư cấu. Hãy dịch đầy đủ, không bỏ sót nội dung kể cả các phân đoạn mô tả hành động hoặc tình cảm.

Output Requirement (JSON):
Trả về JSON object với 3 trường:
- translated_text: Nội dung đã dịch hoàn chỉnh (chỉ chứa phần dịch của NỘI DUNG CHÍNH).
- context_update: Tóm tắt ngắn gọn diễn biến mới để lưu vào memory chương sau.
- character_check: Cập nhật nếu có nhân vật mới hoặc thay đổi xưng hô đáng chú ý.
`;

// Helper: Chờ một khoảng thời gian (ms)
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const translateContent = async (
  data: TranslationRequest
): Promise<TranslationResponse> => {
  if (!apiKey) {
    throw new Error("API Key is missing in environment variables.");
  }

  const primingContext = data.previousChunkText 
    ? `
=== BỐI CẢNH LIỀN TRƯỚC (QUAN TRỌNG: CHỈ ĐỌC ĐỂ HIỂU MẠCH VĂN - KHÔNG ĐƯỢC DỊCH LẠI PHẦN NÀY) ===
...${data.previousChunkText}
=== KẾT THÚC BỐI CẢNH LIỀN TRƯỚC ===
` 
    : "";

  const prompt = `
INPUT DATA:
---
[CONTEXT MEMORY (Tóm tắt diễn biến cũ)]:
${data.contextMemory || "Không có thông tin trước đó."}

${primingContext}

[QT DRAFT (Tham khảo)]:
${data.qtDraft || "Không có bản convert."}

[NỘI DUNG CHÍNH CẦN DỊCH (TRANSLATE THIS SECTION)]:
${data.chapterContent}
---
Hãy dịch phần [NỘI DUNG CHÍNH CẦN DỊCH] sang tiếng Việt theo đúng yêu cầu hệ thống.
`;

  // --- RETRY LOGIC WITH EXPONENTIAL BACKOFF ---
  const MAX_RETRIES = 3;
  let attempt = 0;
  
  // Sử dụng model được chọn hoặc fallback về gemini-3-flash-preview
  const selectedModel = data.model || "gemini-3-flash-preview";

  while (attempt <= MAX_RETRIES) {
    try {
      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: prompt,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          // Tắt bộ lọc an toàn tối đa
          safetySettings: [
            { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
            { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
            { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
            { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
            { category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: 'BLOCK_NONE' },
          ],
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translated_text: {
                type: Type.STRING,
                description: "Bản dịch tiếng Việt hoàn chỉnh với văn phong văn học.",
              },
              context_update: {
                type: Type.STRING,
                description: "Tóm tắt ngắn gọn diễn biến mới để cập nhật bộ nhớ ngữ cảnh.",
              },
              character_check: {
                type: Type.STRING,
                description: "Ghi chú về nhân vật mới, thay đổi xưng hô hoặc các điểm lưu ý về nhân sự.",
              },
            },
            required: ["translated_text", "context_update", "character_check"],
          },
        },
      });

      // 0. Kiểm tra Prompt Feedback (Input Block)
      // Nếu input vi phạm chính sách (Prohibited Content), promptFeedback sẽ chứa blockReason
      if (response.promptFeedback && response.promptFeedback.blockReason) {
         const reason = response.promptFeedback.blockReason;
         // const message = response.promptFeedback.blockReasonMessage; 
         throw new Error(`Google từ chối dịch (Input Policy Violation): ${reason}`);
      }

      // 1. Lấy text từ SDK getter
      let text = response.text;
      
      // 2. Fallback: Nếu getter trả về null/undefined, thử trích xuất thủ công từ candidates
      if (!text && response.candidates && response.candidates.length > 0) {
        const candidate = response.candidates[0];
        if (candidate.content && candidate.content.parts) {
            text = candidate.content.parts.map((p: any) => p.text).join('');
        }
      }

      // 3. Kiểm tra lần cuối
      if (!text) {
        const candidate = response.candidates?.[0];
        const finishReason = candidate?.finishReason;
        
        if (finishReason === 'SAFETY') {
           throw new Error("Nội dung bị Google chặn vì lý do an toàn (Safety Filter).");
        }
        if (finishReason === 'RECITATION') {
           throw new Error("Nội dung bị chặn vì bản quyền (Recitation).");
        }
        if (finishReason === 'OTHER') {
           throw new Error("Lỗi không xác định từ phía Google (FinishReason: OTHER).");
        }
        
        console.error("Gemini Empty Response Debug:", JSON.stringify(response, null, 2));
        throw new Error(`No response from Gemini. Finish Reason: ${finishReason || 'Unknown/Empty'}`);
      }

      // 4. Làm sạch JSON string (đôi khi model trả về Markdown code block dù đã set JSON mode)
      let cleanText = text.trim();
      // Remove ```json and ``` wrap if exists
      if (cleanText.startsWith("```")) {
        cleanText = cleanText.replace(/^```(json)?\n?/, "").replace(/\n?```$/, "");
      }

      return JSON.parse(cleanText) as TranslationResponse;

    } catch (error: any) {
      const errorMsg = JSON.stringify(error);
      const isRateLimit = errorMsg.includes("429") || errorMsg.includes("RESOURCE_EXHAUSTED");
      const isServerOverload = errorMsg.includes("503") || errorMsg.includes("500");
      const isSafety = error.message?.includes("Safety Filter");
      const isPolicy = error.message?.includes("Policy Violation") || errorMsg.includes("PROHIBITED_CONTENT");

      // Nếu là lỗi Safety hoặc Policy, không retry mà báo lỗi luôn
      if (isSafety || isPolicy) {
         throw error;
      }
      
      // Nếu là lỗi Quota hoặc Server Busy, chờ và thử lại
      if ((isRateLimit || isServerOverload) && attempt < MAX_RETRIES) {
        const waitTime = 2000 * Math.pow(2, attempt); // 2s, 4s, 8s
        console.warn(`API Error (${isRateLimit ? 'Rate Limit' : 'Server'}). Retrying in ${waitTime}ms... (Attempt ${attempt + 1}/${MAX_RETRIES})`);
        await delay(waitTime);
        attempt++;
        continue;
      }

      // Nếu hết lượt thử hoặc lỗi khác (như sai format JSON), ném lỗi ra ngoài
      console.error("Translation failed final:", error);
      
      if (attempt === MAX_RETRIES) {
        throw new Error(`Thất bại sau ${MAX_RETRIES} lần thử. Lỗi cuối cùng: ${error.message || 'Unknown Error'}`);
      }
      throw error;
    }
  }

  throw new Error("Unexpected loop exit.");
};