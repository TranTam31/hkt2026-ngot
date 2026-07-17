import { Type, type Schema } from "@google/genai";

// Một dòng roster để nhúng vào prompt cho entity resolution.
export type RosterEntry = {
  id: string;
  name: string;
  aliases: string[];
  team?: string | null;
};

export function buildRoster(entries: RosterEntry[]): string {
  if (entries.length === 0) return "(danh bạ trống)";
  return entries
    .map((e) => {
      const aliases = e.aliases.length ? ` | biệt danh: ${e.aliases.join(", ")}` : "";
      const team = e.team ? ` | team: ${e.team}` : "";
      return `- id=${e.id}, tên: ${e.name}${aliases}${team}`;
    })
    .join("\n");
}

export function buildExtractionPrompt(rawText: string, roster: string): string {
  return `Bạn là engine trích xuất tri thức tổ chức. Nhiệm vụ: đọc đoạn văn bản
lộn xộn (chat/notes/meeting) và bóc ra các mẩu tri thức CÓ CẤU TRÚC.

DANH BẠ THÀNH VIÊN (dùng để nhận diện người):
${roster}

QUY TẮC:
1. Mỗi mẩu tri thức có "type". Các type phổ biến: decision, blocker, status,
   risk, question, action_item, duplication. Nếu không loại nào hợp, tự đặt type
   mô tả ngắn gọn (snake_case).
2. Phân biệt rõ:
   - blocker = việc KHÔNG THỂ tiến cho tới khi được gỡ.
   - risk = có thể chậm/hỏng nhưng vẫn tiến được.
   - duplication = hai bên làm trùng, phí công (KHÔNG phải blocker).
3. "attributes": các field riêng theo type. Ví dụ blocker: {blocked_thing, cause,
   cause_type (dependency|resource|decision|people), severity (low|medium|high)}.
   decision: {reason, alternatives}. Điền hợp lý, thiếu thì bỏ qua field đó.
4. "people": người liên quan. Với mỗi người:
   - Nếu KHỚP danh bạ → user_id = id đó, resolved = true.
   - Nếu KHÔNG chắc / không khớp → user_id = null, resolved = false.
   - LUÔN giữ raw_name = tên/cụm từ gốc trong text. KHÔNG đoán bừa.
   - relation: owner | mentioned | raised_by.
5. "source_span": trích đúng đoạn text gốc tương ứng với mẩu này.
6. Bỏ qua nhiễu (chào hỏi, đùa giỡn, "ok", "thanks"...). Không tạo item cho nhiễu.
7. Nếu không có tri thức nào đáng bóc, trả về {"items": []}.

VĂN BẢN CẦN TRÍCH XUẤT:
"""
${rawText}
"""`;
}

// JSON schema cho Gemini structured output (responseSchema).
export const extractionResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING },
          title: { type: Type.STRING },
          body: { type: Type.STRING },
          // attributes: JSON string vì Gemini schema không hỗ trợ object tự do.
          attributes_json: { type: Type.STRING },
          people: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                user_id: { type: Type.STRING, nullable: true },
                raw_name: { type: Type.STRING },
                relation: {
                  type: Type.STRING,
                  format: "enum",
                  enum: ["owner", "mentioned", "raised_by"],
                },
                resolved: { type: Type.BOOLEAN },
              },
              required: ["user_id", "raw_name", "relation", "resolved"],
            },
          },
          source_span: { type: Type.STRING },
        },
        required: ["type", "title", "body", "attributes_json", "people", "source_span"],
      },
    },
  },
  required: ["items"],
};
