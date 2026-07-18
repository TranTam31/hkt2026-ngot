import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  documentVersionItems,
  sourceChunks,
  sourceDocuments,
  sourceDocumentVersions,
  users,
} from "@/lib/db/schema";
import {
  accessibleSourceDocumentCondition,
  SourceDocumentAccessError,
} from "./access";

export type SourceDocumentSummary = {
  id: string;
  name: string;
  kind: string;
  mimeType: string;
  latestVersion: number;
  updatedAt: string;
  authorName: string | null;
  visibility: "private" | "org";
};

export async function listSourceDocuments(
  viewerId: string,
): Promise<SourceDocumentSummary[]> {
  const rows = await db
    .select({
      id: sourceDocuments.id,
      name: sourceDocuments.name,
      kind: sourceDocuments.kind,
      mimeType: sourceDocuments.mimeType,
      latestVersion: sourceDocuments.latestVersion,
      updatedAt: sourceDocuments.updatedAt,
      authorName: users.name,
      visibility: sourceDocuments.visibility,
    })
    .from(sourceDocuments)
    .leftJoin(users, eq(sourceDocuments.authoredBy, users.id))
    .where(accessibleSourceDocumentCondition(viewerId))
    .orderBy(desc(sourceDocuments.updatedAt));

  return rows.map((row) => ({
    ...row,
    latestVersion: Number(row.latestVersion),
    updatedAt: row.updatedAt.toISOString(),
    authorName: row.authorName ?? null,
    visibility: row.visibility === "org" ? "org" : "private",
  }));
}

export async function getDocumentVersionPlan(
  documentId: string | null,
  originalHash: string,
  contentHash: string,
  viewerId: string,
) {
  if (!documentId) {
    return { document: null, exactVersion: null, nextVersion: 1 };
  }

  const [document] = await db
    .select()
    .from(sourceDocuments)
    .where(
      and(
        eq(sourceDocuments.id, documentId),
        accessibleSourceDocumentCondition(viewerId),
      ),
    )
    .limit(1);
  if (!document) throw new SourceDocumentAccessError();

  const [exactVersion] = await db
    .select({
      id: sourceDocumentVersions.id,
      version: sourceDocumentVersions.version,
      createdAt: sourceDocumentVersions.createdAt,
    })
    .from(sourceDocumentVersions)
    .innerJoin(
      sourceDocuments,
      eq(sourceDocumentVersions.documentId, sourceDocuments.id),
    )
    .where(
      and(
        eq(sourceDocumentVersions.documentId, documentId),
        // Ưu tiên bytes gốc. Với dữ liệu legacy chưa có original_sha256 mới
        // fallback sang extracted-text hash để giữ idempotency cũ.
        sql`(${sourceDocumentVersions.originalHash} = ${originalHash} or (${sourceDocumentVersions.originalHash} is null and ${sourceDocumentVersions.contentHash} = ${contentHash}))`,
        accessibleSourceDocumentCondition(viewerId),
      ),
    )
    .limit(1);

  return {
    document: {
      id: document.id,
      name: document.name,
      latestVersion: document.latestVersion,
    },
    exactVersion: exactVersion
      ? {
          id: exactVersion.id,
          version: exactVersion.version,
          createdAt: exactVersion.createdAt.toISOString(),
        }
      : null,
    nextVersion: document.latestVersion + 1,
  };
}

export async function getSourceDocumentDetail(
  documentId: string,
  viewerId: string,
) {
  const [document] = await db
    .select({
      id: sourceDocuments.id,
      name: sourceDocuments.name,
      kind: sourceDocuments.kind,
      mimeType: sourceDocuments.mimeType,
      latestVersion: sourceDocuments.latestVersion,
      createdAt: sourceDocuments.createdAt,
      updatedAt: sourceDocuments.updatedAt,
      authorName: users.name,
      visibility: sourceDocuments.visibility,
    })
    .from(sourceDocuments)
    .leftJoin(users, eq(sourceDocuments.authoredBy, users.id))
    .where(
      and(
        eq(sourceDocuments.id, documentId),
        accessibleSourceDocumentCondition(viewerId),
      ),
    )
    .limit(1);
  if (!document) return null;

  const versions = await db
    .select({
      id: sourceDocumentVersions.id,
      version: sourceDocumentVersions.version,
      originalFilename: sourceDocumentVersions.originalFilename,
      mimeType: sourceDocumentVersions.mimeType,
      byteSize: sourceDocumentVersions.byteSize,
      extractedText: sourceDocumentVersions.extractedText,
      extractionMethod: sourceDocumentVersions.extractionMethod,
      createdAt: sourceDocumentVersions.createdAt,
      itemCount: sql<number>`count(distinct ${documentVersionItems.id})::int`,
      chunkCount: sql<number>`count(distinct ${sourceChunks.id})::int`,
    })
    .from(sourceDocumentVersions)
    .innerJoin(
      sourceDocuments,
      eq(sourceDocumentVersions.documentId, sourceDocuments.id),
    )
    .leftJoin(
      documentVersionItems,
      eq(documentVersionItems.documentVersionId, sourceDocumentVersions.id),
    )
    .leftJoin(
      sourceChunks,
      eq(sourceChunks.documentVersionId, sourceDocumentVersions.id),
    )
    .where(
      and(
        eq(sourceDocumentVersions.documentId, documentId),
        accessibleSourceDocumentCondition(viewerId),
      ),
    )
    .groupBy(sourceDocumentVersions.id)
    .orderBy(desc(sourceDocumentVersions.version));

  return {
    ...document,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    authorName: document.authorName ?? null,
    visibility: document.visibility === "org" ? "org" : "private",
    versions: versions.map((version) => ({
      ...version,
      itemCount: Number(version.itemCount),
      chunkCount: Number(version.chunkCount),
      createdAt: version.createdAt.toISOString(),
    })),
  };
}
