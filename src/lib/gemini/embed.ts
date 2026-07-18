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

/**
 * Embed nhiều đoạn trong một request. Dùng cho context chunks để tránh biến một
 * lần lưu tài liệu thành hàng chục request riêng lẻ và giảm rủi ro chạm quota.
 */
export async function embedMany(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const result = await ai.models.embedContent({
    model: EMBED_MODEL,
    contents: texts,
    config: { outputDimensionality: EMBED_DIM },
  });
  const embeddings = result.embeddings ?? [];
  if (embeddings.length !== texts.length) {
    throw new Error(
      `Embedding trả về ${embeddings.length} đoạn, kỳ vọng ${texts.length}.`,
    );
  }
  return embeddings.map((entry, index) => {
    const values = entry.values;
    if (!values || values.length !== EMBED_DIM) {
      throw new Error(
        `Embedding đoạn ${index + 1} trả về ${values?.length ?? 0} chiều, kỳ vọng ${EMBED_DIM}.`,
      );
    }
    return values;
  });
}
