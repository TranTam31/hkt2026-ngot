import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  sourceChunks,
  sourceDocuments,
  sourceDocumentVersions,
} from "@/lib/db/schema";

export type RawContextReindexResult = {
  indexedDocuments: number;
  indexedChunks: number;
  failedDocuments: number;
};

/**
 * Retry embeddings cho source đã capture nhưng provider tạm lỗi. Chạy được từ
 * cron mà không cần người dùng mở lại tài liệu; không log hoặc trả raw text.
 */
export async function reindexPendingRawContext(
  documentLimit = 10,
): Promise<RawContextReindexResult> {
  const pending = await db
    .select({
      id: sourceChunks.id,
      text: sourceChunks.text,
      documentId: sourceDocuments.id,
    })
    .from(sourceChunks)
    .innerJoin(
      sourceDocumentVersions,
      eq(sourceChunks.documentVersionId, sourceDocumentVersions.id),
    )
    .innerJoin(
      sourceDocuments,
      eq(sourceDocumentVersions.documentId, sourceDocuments.id),
    )
    .where(
      and(
        eq(sourceChunks.lifecycleState, "captured"),
        isNull(sourceChunks.embedding),
        eq(sourceDocuments.lifecycleState, "active"),
        eq(sourceDocuments.processingState, "captured"),
      ),
    )
    .orderBy(asc(sourceDocuments.updatedAt), asc(sourceChunks.ordinal))
    .limit(Math.max(1, documentLimit) * 48);

  const groups = new Map<string, Array<{ id: string; text: string }>>();
  for (const row of pending) {
    if (!groups.has(row.documentId) && groups.size >= documentLimit) continue;
    const rows = groups.get(row.documentId) ?? [];
    rows.push({ id: row.id, text: row.text });
    groups.set(row.documentId, rows);
  }

  let indexedDocuments = 0;
  let indexedChunks = 0;
  let failedDocuments = 0;
  const { embedMany } = await import("@/lib/gemini/embed");

  for (const [documentId, chunks] of groups) {
    try {
      const embeddings = await embedMany(chunks.map((chunk) => chunk.text));
      await db.transaction(async (tx) => {
        for (let index = 0; index < chunks.length; index++) {
          await tx
            .update(sourceChunks)
            .set({
              embedding: embeddings[index],
              lifecycleState: "active_unverified",
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(sourceChunks.id, chunks[index].id),
                isNull(sourceChunks.embedding),
                eq(sourceChunks.lifecycleState, "captured"),
              ),
            );
        }
        await tx
          .update(sourceDocuments)
          .set({ processingState: "indexed", updatedAt: new Date() })
          .where(eq(sourceDocuments.id, documentId));
      });
      indexedDocuments++;
      indexedChunks += chunks.length;
    } catch {
      // Fail-soft: giữ state captured để cron lần sau retry; không phát tán raw
      // provider error hoặc nội dung nguồn vào logs/API.
      failedDocuments++;
    }
  }

  return { indexedDocuments, indexedChunks, failedDocuments };
}
