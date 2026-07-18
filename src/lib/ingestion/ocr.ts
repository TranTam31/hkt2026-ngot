import { Type, type Schema } from "@google/genai";
import { z } from "zod";
import { CHAT_MODEL, generateWithRetry } from "@/lib/gemini/client";

const ocrResultSchema = z.object({
  text: z.string().trim().min(1),
});

const ocrResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    text: { type: Type.STRING },
  },
  required: ["text"],
};

/**
 * OCR/understanding cho ảnh và PDF scan. Output chỉ là văn bản nguồn; mọi nguồn
 * sau đó vẫn đi qua cùng Extraction Engine như paste-in và DOCX/PDF text.
 */
export async function extractTextWithGemini(
  bytes: Buffer,
  mimeType: string,
): Promise<string> {
  const result = await generateWithRetry({
    model: CHAT_MODEL,
    contents: [
      {
        inlineData: {
          mimeType,
          data: bytes.toString("base64"),
        },
      },
      {
        text: `Hãy trích xuất toàn bộ nội dung có ích trong tài liệu này bằng tiếng
Việt hoặc giữ nguyên ngôn ngữ gốc. Giữ thứ tự đọc, tiêu đề, danh sách, số liệu,
tên người và các dòng trong bảng. Với sơ đồ/ảnh không có chữ, mô tả ngắn gọn
những dữ kiện vận hành nhìn thấy được. Không suy đoán phần không nhìn rõ, không
thêm lời dẫn hay nhận xét. Trả JSON đúng schema.`,
      },
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: ocrResponseSchema,
    },
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(result.text ?? "{}");
  } catch {
    throw new Error("Không đọc được nội dung từ ảnh/PDF scan.");
  }
  return ocrResultSchema.parse(parsed).text;
}

