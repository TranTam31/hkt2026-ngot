import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { sourceChunks, sourceDocuments } from "@/lib/db/schema";

export type ContextLifecycleResult = {
  expiredChunks: number;
  archivedDocuments: number;
  archivedChunks: number;
};

/**
 * Job idempotent cho cron/maintenance. Hết hạn chỉ loại khỏi active retrieval và
 * archive; không tự xoá bằng chứng. Purge vật lý phải là thao tác quản trị riêng.
 */
export async function applyRawContextLifecycle(
  now = new Date(),
): Promise<ContextLifecycleResult> {
  return db.transaction(async (tx) => {
    const expired = await tx
      .update(sourceChunks)
      .set({ lifecycleState: "expired", updatedAt: now })
      .where(
        and(
          eq(sourceChunks.lifecycleState, "active_unverified"),
          lte(sourceChunks.expiresAt, now),
        ),
      )
      .returning({ id: sourceChunks.id });

    const archivedDocuments = await tx
      .update(sourceDocuments)
      .set({ lifecycleState: "archived", archivedAt: now, updatedAt: now })
      .where(
        and(
          eq(sourceDocuments.lifecycleState, "active"),
          lte(sourceDocuments.retentionUntil, now),
        ),
      )
      .returning({ id: sourceDocuments.id });

    let archivedChunkCount = 0;
    if (archivedDocuments.length > 0) {
      const archivedChunks = await tx
        .update(sourceChunks)
        .set({ lifecycleState: "archived", updatedAt: now })
        .where(sql`${sourceChunks.documentVersionId} in (
          select sdv.id
          from source_document_versions sdv
          where sdv.document_id in (${sql.join(
            archivedDocuments.map((document) => sql`${document.id}::uuid`),
            sql`, `,
          )})
        ) and ${sourceChunks.lifecycleState} <> 'archived'`)
        .returning({ id: sourceChunks.id });
      archivedChunkCount = archivedChunks.length;
    }

    return {
      expiredChunks: expired.length,
      archivedDocuments: archivedDocuments.length,
      archivedChunks: archivedChunkCount,
    };
  });
}
