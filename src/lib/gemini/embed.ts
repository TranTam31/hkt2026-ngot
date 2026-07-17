import { ai, EMBED_MODEL, EMBED_DIM } from "./client";

/**
 * Tạo embedding cho một đoạn text. Trả về vector 768 chiều.
 * gemini-embedding-001 dùng outputDimensionality để lấy đúng 768.
 */
export async function embed(text: string): Promise<number[]> {
  const result = await ai.models.embedContent({
    model: EMBED_MODEL,
    contents: text,
    config: { outputDimensionality: EMBED_DIM },
  });

  const values = result.embeddings?.[0]?.values;
  if (!values || values.length !== EMBED_DIM) {
    throw new Error(
      `Embedding trả về ${values?.length ?? 0} chiều, kỳ vọng ${EMBED_DIM}.`,
    );
  }
  return values;
}
