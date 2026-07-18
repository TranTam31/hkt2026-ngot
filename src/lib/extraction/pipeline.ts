import { createHash, randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import {
  documentVersionItems,
  itemLinks,
  itemPeople,
  knowledgeItem,
  sourceChunks,
  sourceDocuments,
  sourceDocumentVersions,
} from "@/lib/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { extract } from "./extract";
import { reconcile, type ReconciledItem, type Verdict } from "./reconcile";
import { getRoster } from "@/lib/db/queries";
import { resolveName } from "./resolve";
import type { ExtractedItem } from "./schema";
import type { CommitItemPayload } from "./commit-schema";
import type { DocumentCommitInput } from "@/lib/ingestion/types";
import {
  assertRetrievalViewerId,
  type RetrievalViewerId,
} from "@/lib/rag/access";
import { accessibleSourceDocumentCondition } from "@/lib/ingestion/access";
import type { PreparedContext } from "@/lib/ingestion/context-chunks";
import { rawContextRetentionUntil } from "@/lib/ingestion/retention";
import {
  publicCandidateSourceText,
  stripPrivateProvenance,
} from "@/lib/ingestion/promotion-policy";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── ANALYZE: extract + reconcile (KHÔNG ghi DB). Trả về để preview. ──
export async function analyze(
  rawText: string,
  viewerId: RetrievalViewerId,
): Promise<ReconciledItem[]> {
  assertRetrievalViewerId(viewerId);
  const roster = await getRoster();
  const items = await extract(rawText, roster);
  if (items.length === 0) return [];
  // Luồng fact/work-intent hiện hữu đều commit knowledge org. Chỉ reconcile
  // trong cùng miền org để không tạo verdict trỏ vào private item rồi fail/stale
  // ở commit, và không dùng tri thức riêng làm căn cứ thay đổi tri thức chung.
  return reconcile(items, null);
}

// Payload được validate tại API boundary bằng commit-schema; tầng domain vẫn
// chạy assertCommitItem để bảo vệ mọi caller nội bộ (seed/document/work-intent).
export type CommitItem = CommitItemPayload;

export type CommitOptions = {
  authoredBy?: string | null;
  teamId?: string | null;
  /** Visibility của knowledge_item được người dùng chọn để công bố. */
  visibility?: "private" | "org";
  /** ACL độc lập của raw source; document mới luôn nên là private. */
  documentVisibility?: "private" | "org";
  sourceLink?: string | null;
  rawSourceText?: string;
};

export type CommittedResult = {
  id: string;
  type: string;
  title: string;
  verdict: Verdict;
  action: "created" | "versioned" | "reused";
  revision: number;
  linkedTo: string | null;
  supersededId: string | null;
};

export type CommittedDocument = {
  id: string;
  name: string;
  versionId: string;
  version: number;
  chunkCount: number;
  duplicate: boolean;
  contextIndexed: boolean;
};

export type DocumentCommitResult = {
  saved: CommittedResult[];
  document: CommittedDocument;
};

type LockedItem = {
  id: string;
  type: string;
  version_set_id: string;
  revision: number;
  is_current: boolean;
  visibility: string;
  authored_by: string | null;
};

export class StaleReconciliationError extends Error {
  constructor(message = "Kho tri thức đã thay đổi. Vui lòng phân tích lại trước khi lưu.") {
    super(message);
    this.name = "StaleReconciliationError";
  }
}

function canonicalItemHash(item: ExtractedItem, safeSourceText: string): string {
  const canonical = JSON.stringify({
    type: item.type.trim(),
    title: item.title.trim(),
    body: item.body.trim(),
    attributes: item.attributes,
    source: safeSourceText,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function assertCommitItem(ci: CommitItem) {
  if (!ci.item.source_span.trim()) {
    throw new Error("Mỗi tri thức phải có source_span để truy nguồn.");
  }
  if (
    ci.embedding.length !== 768 ||
    ci.embedding.some((value) => !Number.isFinite(value))
  ) {
    throw new Error("Embedding không hợp lệ.");
  }
  if (ci.verdict !== "new" && (!ci.targetId || !UUID_RE.test(ci.targetId))) {
    throw new StaleReconciliationError("Item đối chiếu không còn target hợp lệ.");
  }
}

function assertPreparedContext(
  documentInput: DocumentCommitInput,
  context: PreparedContext | undefined,
) {
  if (!context) throw new Error("Thiếu context chunks đã được server phân tích.");
  const source = documentInput.extractedText
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
  const ordinals = new Set<number>();
  if (context.chunks.length === 0) {
    throw new Error("Tài liệu chưa có context chunk để lưu.");
  }
  for (const [index, chunk] of context.chunks.entries()) {
    if (ordinals.has(chunk.ordinal)) {
      throw new Error("Context chunks có ordinal trùng nhau.");
    }
    if (chunk.ordinal !== index + 1) {
      throw new Error("Context chunks không có thứ tự liên tục.");
    }
    ordinals.add(chunk.ordinal);
    const expectedHash = createHash("sha256")
      .update(chunk.text, "utf8")
      .digest("hex");
    if (expectedHash !== chunk.contentHash) {
      throw new Error("Context chunk không còn khớp content hash.");
    }
    const normalizedChunk = chunk.text
      .normalize("NFC")
      .replace(/\s+/g, " ")
      .trim();
    if (!normalizedChunk || !source.includes(normalizedChunk)) {
      throw new Error("Context chunk không thuộc nội dung nguồn đã ký.");
    }
    if (
      chunk.embedding !== null &&
      (chunk.embedding.length !== 768 ||
        chunk.embedding.some((value) => !Number.isFinite(value)))
    ) {
      throw new Error("Embedding context chunk không hợp lệ.");
    }
  }
}

const VERDICT_TO_RELATION: Record<Verdict, string | null> = {
  new: null,
  duplicate: null,
  supersedes: "supersedes",
  relates_to: "relates_to",
};

async function commitBatch(
  items: CommitItem[],
  opts: CommitOptions,
  documentInput?: DocumentCommitInput,
  preparedContext?: PreparedContext,
): Promise<{ saved: CommittedResult[]; document: CommittedDocument | null }> {
  for (const item of items) assertCommitItem(item);
  const authoritativeSourceText =
    opts.rawSourceText ?? documentInput?.extractedText;
  if (authoritativeSourceText) {
    const normalizedRaw = authoritativeSourceText
      .normalize("NFC")
      .replace(/\s+/g, " ")
      .trim();
    for (const { item } of items) {
      const normalizedSpan = item.source_span
        .normalize("NFC")
        .replace(/\s+/g, " ")
        .trim();
      if (!normalizedRaw.includes(normalizedSpan)) {
        throw new Error("Trích dẫn không còn thuộc nội dung nguồn đã phân tích.");
      }
    }
  }
  if (opts.visibility === "private" && !opts.authoredBy) {
    throw new Error("Tri thức riêng tư phải có người sở hữu.");
  }
  if (documentInput && (opts.documentVisibility ?? "private") === "private" && !opts.authoredBy) {
    throw new Error("Tài liệu nguồn riêng tư phải có người sở hữu.");
  }
  if (documentInput) assertPreparedContext(documentInput, preparedContext);
  const roster = await getRoster();

  return db.transaction(async (tx) => {
    let document: CommittedDocument | null = null;
    let documentVersionId: string | null = null;
    let contextRows: Array<{ id: string; text: string }> = [];
    let sourceLink = opts.sourceLink ?? null;
    const knowledgeVisibility: "private" | "org" = opts.visibility ?? "org";
    // ACL của raw source tách khỏi knowledge. Phiên bản mới luôn kế thừa document gốc.
    let effectiveDocumentVisibility: "private" | "org" =
      opts.documentVisibility ?? "private";

    if (documentInput) {
      const recomputedHash = createHash("sha256")
        .update(documentInput.extractedText.trim(), "utf8")
        .digest("hex");
      if (recomputedHash !== documentInput.contentHash) {
        throw new Error("Nội dung tài liệu đã thay đổi sau bước phân tích.");
      }

      let documentId = documentInput.documentId;
      let documentName = documentInput.name;
      let nextVersion = 1;

      if (documentId) {
        const [locked] = await tx
          .select({
            id: sourceDocuments.id,
            name: sourceDocuments.name,
            latestVersion: sourceDocuments.latestVersion,
            visibility: sourceDocuments.visibility,
            processingState: sourceDocuments.processingState,
          })
          .from(sourceDocuments)
          .where(
            and(
              eq(sourceDocuments.id, documentId),
              accessibleSourceDocumentCondition(opts.authoredBy ?? ""),
            ),
          )
          .for("update");
        if (!locked) {
          throw new StaleReconciliationError(
            "Tài liệu nguồn không còn khả dụng. Vui lòng phân tích lại.",
          );
        }
        documentName = locked.name;
        effectiveDocumentVisibility = locked.visibility === "org" ? "org" : "private";

        const exact = await tx
          .select({
            id: sourceDocumentVersions.id,
            version: sourceDocumentVersions.version,
            chunkCount: sql<number>`(
              select count(*)::int from ${sourceChunks}
              where ${sourceChunks.documentVersionId} = ${sourceDocumentVersions.id}
            )`,
          })
          .from(sourceDocumentVersions)
          .where(
            sql`${sourceDocumentVersions.documentId} = ${documentId} and (${sourceDocumentVersions.originalHash} = ${documentInput.originalHash} or (${sourceDocumentVersions.originalHash} is null and ${sourceDocumentVersions.contentHash} = ${documentInput.contentHash}))`,
          )
          .limit(1);
        if (exact[0]) {
          const duplicateDocument: CommittedDocument = {
            id: documentId,
            name: documentName,
            versionId: exact[0].id,
            version: exact[0].version,
            chunkCount: Number(exact[0].chunkCount),
            duplicate: true,
            contextIndexed: locked.processingState === "indexed",
          };
          // Retry chỉ lưu nguồn không tạo thêm gì. Nếu đây là version hiện hành
          // và user đang publish candidate, tái sử dụng version/chunk bất biến để
          // hoàn tất promotion — không buộc họ sửa file chỉ để tạo version mới.
          if (
            items.length === 0 ||
            Number(exact[0].version) !== Number(locked.latestVersion)
          ) {
            return { saved: [], document: duplicateDocument };
          }
          documentVersionId = exact[0].id;
          contextRows = await tx
            .select({ id: sourceChunks.id, text: sourceChunks.text })
            .from(sourceChunks)
            .where(eq(sourceChunks.documentVersionId, exact[0].id));
          sourceLink = `/documents/${documentId}?version=${exact[0].version}`;
          document = duplicateDocument;
        } else {
          nextVersion = Number(locked.latestVersion) + 1;
        }
      } else {
        const [created] = await tx
          .insert(sourceDocuments)
          .values({
            name: documentInput.name,
            kind: documentInput.kind,
            mimeType: documentInput.mimeType,
            authoredBy: opts.authoredBy ?? null,
            teamId: opts.teamId ?? null,
            visibility: effectiveDocumentVisibility,
            sourceChannel: documentInput.sourceChannel,
            processingState: "indexing",
            lifecycleState: "active",
            retentionUntil: rawContextRetentionUntil(),
            metadata: {
              context_policy: "private_unverified_v1",
            },
            latestVersion: 0,
          })
          .returning({ id: sourceDocuments.id, name: sourceDocuments.name });
        documentId = created.id;
        documentName = created.name;
      }

      if (!document) {
        const [versionRow] = await tx
          .insert(sourceDocumentVersions)
          .values({
            documentId,
            version: nextVersion,
            originalHash: documentInput.originalHash,
            contentHash: documentInput.contentHash,
            originalFilename: documentInput.originalFilename,
            mimeType: documentInput.mimeType,
            byteSize: documentInput.byteSize,
            extractedText: documentInput.extractedText,
            extractionMethod: documentInput.extractionMethod,
            createdBy: opts.authoredBy ?? null,
          })
          .returning({ id: sourceDocumentVersions.id });
        documentVersionId = versionRow.id;

        const retentionUntil = rawContextRetentionUntil();
        if (preparedContext && preparedContext.chunks.length > 0) {
          contextRows = await tx
            .insert(sourceChunks)
            .values(
              preparedContext.chunks.map((chunk) => ({
                documentVersionId: versionRow.id,
                ordinal: chunk.ordinal,
                text: chunk.text,
                contentHash: chunk.contentHash,
                sourceLocator: chunk.locator,
                embedding: chunk.embedding,
                lifecycleState: chunk.embedding
                  ? "active_unverified"
                  : "captured",
                expiresAt: retentionUntil,
                metadata: {
                  truth_status: "unverified_source",
                  retrieval_lane: "private_context",
                },
              })),
            )
            .returning({ id: sourceChunks.id, text: sourceChunks.text });
        }

        // Version cũ vẫn giữ để audit/history nhưng không còn tham gia current raw
        // retrieval. Không cố map superseded_by theo ordinal vì chunking có thể đổi.
        await tx
          .update(sourceChunks)
          .set({ lifecycleState: "superseded", updatedAt: new Date() })
          .where(
            sql`${sourceChunks.documentVersionId} in (
              select id from source_document_versions
              where document_id = ${documentId} and id <> ${versionRow.id}
            ) and ${sourceChunks.lifecycleState} in ('captured', 'indexed', 'active_unverified')`,
          );

        await tx
          .update(sourceDocuments)
          .set({
            latestVersion: nextVersion,
            kind: documentInput.kind,
            mimeType: documentInput.mimeType,
            sourceChannel: documentInput.sourceChannel,
            processingState: preparedContext?.indexed ? "indexed" : "captured",
            lifecycleState: "active",
            retentionUntil,
            metadata: sql`${sourceDocuments.metadata} || ${JSON.stringify({
              context_policy: "private_unverified_v1",
              context_indexed: Boolean(preparedContext?.indexed),
              context_chunk_count: preparedContext?.chunks.length ?? 0,
              ...(preparedContext?.indexingError
                ? { indexing_error: "embedding_failed" }
                : {}),
            })}::jsonb`,
            updatedAt: new Date(),
          })
          .where(eq(sourceDocuments.id, documentId));

        sourceLink = `/documents/${documentId}?version=${nextVersion}`;
        document = {
          id: documentId,
          name: documentName,
          versionId: documentVersionId,
          version: nextVersion,
          chunkCount: contextRows.length,
          duplicate: false,
          contextIndexed: Boolean(preparedContext?.indexed),
        };
      }
    }

    const out: CommittedResult[] = [];
    const publishesFromPrivateSource =
      Boolean(document) &&
      effectiveDocumentVisibility === "private" &&
      knowledgeVisibility === "org";

    for (const ci of items) {
      const item = ci.item;
      const safeSourceText = publishesFromPrivateSource
        ? publicCandidateSourceText(item)
        : item.source_span.trim();
      // Idempotency bám đúng phần nội dung thực tế được công bố.
      const contentHash = canonicalItemHash(item, safeSourceText);
      let target: LockedItem | null = null;
      const sourceChunk = contextRows.find((chunk) => {
        const haystack = chunk.text.normalize("NFC").replace(/\s+/g, " ").trim();
        const needle = item.source_span
          .normalize("NFC")
          .replace(/\s+/g, " ")
          .trim();
        return Boolean(needle) && haystack.includes(needle);
      });

      // Retry/replay của chính payload analyze phải idempotent. Advisory lock
      // đóng race giữa hai request đồng thời mà không cần thêm bảng receipt.
      if (ci.verdict === "new") {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${contentHash}, 0))`,
        );
        const [existingExact] = await tx
          .select({
            id: knowledgeItem.id,
            type: knowledgeItem.type,
            title: knowledgeItem.title,
            revision: knowledgeItem.revision,
          })
          .from(knowledgeItem)
          .where(
            and(
              eq(knowledgeItem.contentHash, contentHash),
              eq(knowledgeItem.isCurrent, true),
              eq(knowledgeItem.visibility, knowledgeVisibility),
              knowledgeVisibility === "private"
                ? opts.authoredBy
                  ? eq(knowledgeItem.authoredBy, opts.authoredBy)
                  : sql`${knowledgeItem.authoredBy} is null`
                : undefined,
            ),
          )
          .limit(1);
        if (existingExact) {
          if (documentVersionId) {
            await tx
              .insert(documentVersionItems)
              .values({
                documentVersionId,
                sourceChunkId: sourceChunk?.id ?? null,
                itemId: existingExact.id,
                relation: "carried_forward",
                sourceExcerpt: item.source_span,
                sourceLocator:
                  (item.attributes.source_locator as Record<string, unknown>) ?? {},
              })
              .onConflictDoNothing();
          }
          out.push({
            id: existingExact.id,
            type: existingExact.type,
            title: existingExact.title,
            verdict: "duplicate",
            action: "reused",
            revision: Number(existingExact.revision),
            linkedTo: existingExact.id,
            supersededId: null,
          });
          continue;
        }
      }

      if (ci.verdict !== "new" && ci.targetId) {
        const rows = await tx.execute<LockedItem>(sql`
          select id, type, version_set_id, revision, is_current, visibility, authored_by
          from knowledge_item
          where id = ${ci.targetId}
            and visibility = ${knowledgeVisibility}
            and (
              ${knowledgeVisibility} <> 'private'
              or authored_by = ${opts.authoredBy ?? null}::uuid
            )
          for update
        `);
        target = rows[0] ?? null;
        if (!target || !target.is_current) throw new StaleReconciliationError();
      }

      // Duplicate là idempotent: KHÔNG tạo knowledge_item thứ hai.
      // Với document mới, chỉ thêm provenance "carried_forward".
      if (ci.verdict === "duplicate") {
        if (!target) throw new StaleReconciliationError();
        if (documentVersionId) {
          await tx
            .insert(documentVersionItems)
            .values({
              documentVersionId,
              sourceChunkId: sourceChunk?.id ?? null,
              itemId: target.id,
              relation: "carried_forward",
              sourceExcerpt: item.source_span,
              sourceLocator:
                (item.attributes.source_locator as Record<string, unknown>) ?? {},
            })
            .onConflictDoNothing();
        }
        out.push({
          id: target.id,
          type: item.type,
          title: item.title,
          verdict: ci.verdict,
          action: "reused",
          revision: Number(target.revision),
          linkedTo: target.id,
          supersededId: null,
        });
        continue;
      }

      let versionSetId: string = randomUUID();
      let revision = 1;
      let supersededId: string | null = null;

      if (ci.verdict === "supersedes") {
        if (!target) throw new StaleReconciliationError();
        versionSetId = target.version_set_id;
        revision = Number(target.revision) + 1;
        supersededId = target.id;

        // Đóng head cũ TRƯỚC khi tạo head mới; partial unique index + transaction
        // bảo đảm không thể có hai revision current trong cùng lineage.
        await tx
          .update(knowledgeItem)
          .set({
            isCurrent: false,
            validTo: new Date(),
            attributes: sql`${knowledgeItem.attributes} || jsonb_build_object('superseded_by_pending', true, 'superseded', true)`,
          })
          .where(eq(knowledgeItem.id, target.id));
      }

      // Locator và định danh document vẫn ở provenance private. Org item chỉ
      // nhận đúng source_span mà người dùng đã chọn cùng candidate.
      const safeAttributes = publishesFromPrivateSource
        ? stripPrivateProvenance(item.attributes)
        : { ...item.attributes };
      const attributes: Record<string, unknown> = {
        ...safeAttributes,
        source_excerpt: safeSourceText,
        publication_state: publishesFromPrivateSource
          ? "published_explicit"
          : "published",
        version_reason: ci.verdict === "supersedes" ? "update" : "capture",
        provenance_visibility: publishesFromPrivateSource ? "private" : effectiveDocumentVisibility,
        ...(!publishesFromPrivateSource && document
          ? {
              source_document_id: document.id,
              source_document_version_id: document.versionId,
              source_document_version: document.version,
            }
          : {}),
      };

      const [row] = await tx
        .insert(knowledgeItem)
        .values({
          type: item.type,
          title: item.title,
          body: item.body,
          attributes,
          sourceText: safeSourceText,
          sourceLink: publishesFromPrivateSource ? null : sourceLink,
          authoredBy: opts.authoredBy ?? null,
          teamId: opts.teamId ?? null,
          visibility: knowledgeVisibility,
          versionSetId,
          revision,
          isCurrent: true,
          contentHash,
          embedding: ci.embedding,
        })
        .returning({ id: knowledgeItem.id });

      if (item.people.length > 0) {
        await tx.insert(itemPeople).values(
          item.people.map((person) => {
            const resolved = resolveName(person.raw_name, roster);
            return {
              itemId: row.id,
              userId: resolved.userId,
              rawName: person.raw_name,
              relation: person.relation,
              resolved: resolved.resolved,
              ambiguous: resolved.ambiguous,
              candidateIds: resolved.candidateIds,
            };
          }),
        );
      }

      const relation =
        ci.verdict === "relates_to"
          ? item.type === "outcome"
            ? "result_of"
            : item.type === "lesson"
              ? "learned_from"
              : "relates_to"
          : VERDICT_TO_RELATION[ci.verdict];
      if (relation && target) {
        await tx
          .insert(itemLinks)
          .values({ fromId: row.id, toId: target.id, relation })
          .onConflictDoNothing();
      }

      if (supersededId) {
        await tx
          .update(knowledgeItem)
          .set({
            attributes: sql`${knowledgeItem.attributes} - 'superseded_by_pending' || jsonb_build_object('superseded_by', ${row.id}::text, 'superseded', true)`,
          })
          .where(eq(knowledgeItem.id, supersededId));
      }

      if (documentVersionId) {
        await tx
          .insert(documentVersionItems)
          .values({
            documentVersionId,
            sourceChunkId: sourceChunk?.id ?? null,
            itemId: row.id,
            relation: "introduced",
            sourceExcerpt: item.source_span,
            sourceLocator:
              (item.attributes.source_locator as Record<string, unknown>) ?? {},
          })
          .onConflictDoNothing();
      }

      out.push({
        id: row.id,
        type: item.type,
        title: item.title,
        verdict: ci.verdict,
        action: ci.verdict === "supersedes" ? "versioned" : "created",
        revision,
        linkedTo: target?.id ?? null,
        supersededId,
      });
    }

    return { saved: out, document };
  });
}

// ── COMMIT: paste-in/status capture, không có document lineage. ──
export async function commit(
  items: CommitItem[],
  opts: CommitOptions = {},
): Promise<CommittedResult[]> {
  const result = await commitBatch(items, opts);
  return result.saved;
}

// ── COMMIT DOCUMENT: lưu document version + semantic items trong 1 transaction. ──
export async function commitDocument(
  items: CommitItem[],
  document: DocumentCommitInput,
  opts: CommitOptions = {},
): Promise<DocumentCommitResult> {
  // Chunks/embeddings được server tạo ở bước analyze và nằm trong analysis
  // receipt đã ký. Commit không gọi Gemini lần hai; Zod + receipt chống sửa payload.
  const preparedContext: PreparedContext = {
    chunks: document.chunks,
    indexed: document.chunks.every((chunk) => chunk.embedding !== null),
    indexingError: document.indexingError,
  };
  const result = await commitBatch(items, opts, document, preparedContext);
  if (!result.document) throw new Error("Không tạo được phiên bản tài liệu.");
  return { saved: result.saved, document: result.document };
}
