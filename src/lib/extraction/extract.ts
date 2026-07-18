import { CHAT_MODEL, generateWithRetry } from "@/lib/gemini/client";
import {
  buildExtractionPrompt,
  buildRoster,
  extractionResponseSchema,
  type ExtractionSourceKind,
  type RosterEntry,
} from "./prompt";
import {
  extractionResultSchema,
  type ExtractedItem,
} from "./schema";

/**
 * Bóc tách tri thức từ raw text. Hàm DÙNG CHUNG cho mọi nguồn capture.
 * @param rawText  đoạn văn bản lộn xộn
 * @param roster   danh bạ user để entity resolution (có thể rỗng)
 */
export async function extract(
  rawText: string,
  roster: RosterEntry[] = [],
  options: { sourceKind?: ExtractionSourceKind } = {},
): Promise<ExtractedItem[]> {
  const prompt = buildExtractionPrompt(
    rawText,
    buildRoster(roster),
    options.sourceKind,
  );
  const result = await generateWithRetry({
    model: CHAT_MODEL,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: extractionResponseSchema,
    },
  });
  const raw = result.text ?? "";

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Gemini không trả về JSON hợp lệ:\n" + raw.slice(0, 500));
  }

  // Chuẩn hóa: đưa attributes_json (string) về attributes (object) trước khi validate.
  const rawObj = parsed as { items?: Array<Record<string, unknown>> };
  const normalized = {
    items: (rawObj.items ?? []).map((it) => {
      let attributes: Record<string, unknown> = {};
      const aj = it.attributes_json;
      if (typeof aj === "string" && aj.trim()) {
        try {
          attributes = JSON.parse(aj);
        } catch {
          attributes = { _raw: aj };
        }
      }
      return { ...it, attributes };
    }),
  };

  const validated = extractionResultSchema.parse(normalized);
  return validated.items;
}
