import { db } from "@/lib/db";
import { knowledgeItem, itemPeople, itemLinks } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { extract } from "./extract";
import { reconcile, type ReconciledItem, type Verdict } from "./reconcile";
import { getRoster } from "@/lib/db/queries";
import type { ExtractedItem } from "./schema";
import type { ExtractionSourceKind } from "./prompt";
import { EMBED_DIM } from "@/lib/gemini/config";
import {
  hasCanonicalAuthority,
  isCanonicalKnowledge,
  stripServerOwnedKnowledgeMetadata,
  withCanonicalMetadata,
  type CanonicalMetadata,
} from "@/lib/knowledge/metadata";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StaleKnowledgeError extends Error {
  constructor() {
    super(
      "Tri thức liên quan đã thay đổi sau lúc phân tích. Hãy phân tích lại nguồn trước khi xuất bản.",
    );
    this.name = "StaleKnowledgeError";
  }
}

// ── ANALYZE: extract + reconcile (KHÔNG ghi DB). Trả về để preview. ──
export async function analyze(
  rawText: string,
  options: { sourceKind?: ExtractionSourceKind } = {},
): Promise<ReconciledItem[]> {
  const roster = await getRoster();
  const items = await extract(rawText, roster, options);
  if (items.length === 0) return [];
  return reconcile(items);
}

// Một item người dùng đã duyệt, gửi lên để commit.
export type CommitItem = {
  item: ExtractedItem;
  embedding: number[];
  verdict: Verdict;
  targetId: string | null;
  /** Hash server-side của approval token, dùng để commit idempotent. */
  curationApprovalId?: string;
};

export type CommitOptions = {
  authoredBy?: string | null;
  teamId?: string | null;
  visibility?: "private" | "org";
  sourceLink?: string | null;
  /** Chỉ endpoint chuyên gia được truyền option này. Metadata được server gắn. */
  canonical?: CanonicalMetadata;
};

export type CommittedResult = {
  id: string;
  type: string;
  title: string;
  verdict: Verdict;
  linkedTo: string | null;
  supersededId: string | null;
};

const VERDICT_TO_RELATION: Record<Verdict, string | null> = {
  new: null,
  duplicate: "duplicates",
  supersedes: "supersedes",
  relates_to: "relates_to",
};

// ── COMMIT: ghi các item đã duyệt + tạo item_links + đánh dấu superseded. ──
export async function commit(
  items: CommitItem[],
  opts: CommitOptions = {},
): Promise<CommittedResult[]> {
  if (
    opts.canonical &&
    (!opts.authoredBy || opts.authoredBy !== opts.canonical.verifiedBy)
  ) {
    throw new Error("Tri thức chuẩn phải có người đóng góp trùng người xác nhận.");
  }

  return db.transaction(async (tx) => {
    const out: CommittedResult[] = [];

    for (const ci of items) {
      // Capture thường không tạo duplicate. Với nguồn chuyên gia, duplicate của
      // một nguồn thường vẫn có giá trị mới vì nó bổ sung sự chứng thực canonical.
      if (ci.verdict === "duplicate" && !opts.canonical) continue;
      if (
        ci.embedding.length !== EMBED_DIM ||
        ci.embedding.some((value) => !Number.isFinite(value))
      ) {
        throw new Error("Embedding không hợp lệ.");
      }
      if (
        ci.curationApprovalId &&
        !/^[a-f0-9]{64}$/.test(ci.curationApprovalId)
      ) {
        throw new Error("Curation approval id không hợp lệ.");
      }

      if (opts.canonical && ci.curationApprovalId) {
        // Khóa theo candidate trong phạm vi transaction: hai request đồng thời
        // không thể cùng vượt qua check rồi insert hai canonical row giống nhau.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${ci.curationApprovalId}, 0))`,
        );
        const [alreadyCommitted] = await tx
          .select({ id: knowledgeItem.id })
          .from(knowledgeItem)
          .where(
            sql`${knowledgeItem.attributes}->>'curation_approval_id' = ${ci.curationApprovalId}`,
          )
          .limit(1);
        if (alreadyCommitted) continue;
      }

      const it = ci.item;
      const sourceText = (it.source_span || it.body || it.title).trim();
      if (!sourceText) throw new Error("Tri thức không có source_text.");

      let effectiveVerdict = ci.verdict;
      let relation = VERDICT_TO_RELATION[effectiveVerdict];
      let targetAttributes: Record<string, unknown> | null = null;

      if (relation && ci.targetId && UUID_RE.test(ci.targetId)) {
        const [target] = await tx
          .select({ attributes: knowledgeItem.attributes })
          .from(knowledgeItem)
          .where(eq(knowledgeItem.id, ci.targetId))
          .limit(1)
          .for("update");
        targetAttributes = target?.attributes ?? null;
        if (!target) {
          if (opts.canonical) throw new StaleKnowledgeError();
          relation = null;
          effectiveVerdict = "new";
        }
      } else {
        relation = null;
        if (effectiveVerdict !== "new") effectiveVerdict = "new";
      }

      // Token có thể được commit sau khi một chuyên gia khác đã thay phiên bản
      // đích. Row lock + kiểm tra lại trong transaction ngăn tạo hai nhánh v2.
      if (
        opts.canonical &&
        hasCanonicalAuthority(targetAttributes) &&
        !isCanonicalKnowledge(targetAttributes)
      ) {
        throw new StaleKnowledgeError();
      }

      if (effectiveVerdict === "duplicate" && opts.canonical) {
        if (isCanonicalKnowledge(targetAttributes)) continue;
        effectiveVerdict = "relates_to";
        relation = "relates_to";
      }

      // Nguồn chuẩn có quyền ưu tiên khi RAG trả lời hiện hành, nhưng không được
      // dùng một verdict LLM để vô hiệu hóa bản ghi lịch sử/capture thông thường.
      if (
        effectiveVerdict === "supersedes" &&
        opts.canonical &&
        !isCanonicalKnowledge(targetAttributes)
      ) {
        effectiveVerdict = "relates_to";
        relation = "relates_to";
      }

      // Ghi nhận mới từ capture thường có thể liên quan tới nguồn chuẩn, nhưng
      // không được tự động hạ hiệu lực nguồn chuẩn. Việc đó cần chuyên gia duyệt.
      if (
        effectiveVerdict === "supersedes" &&
        isCanonicalKnowledge(targetAttributes) &&
        !opts.canonical
      ) {
        effectiveVerdict = "relates_to";
        relation = "relates_to";
      }

      const previousVersion =
        typeof targetAttributes?.canonical_version === "number"
          ? targetAttributes.canonical_version
          : 0;
      const attributes = opts.canonical
        ? withCanonicalMetadata(it.attributes, {
            ...opts.canonical,
            version:
              effectiveVerdict === "supersedes" &&
              isCanonicalKnowledge(targetAttributes)
                ? previousVersion + 1
                : 1,
          })
        : stripServerOwnedKnowledgeMetadata(it.attributes);
      if (opts.canonical && ci.curationApprovalId) {
        attributes.curation_approval_id = ci.curationApprovalId;
      }

      const [row] = await tx
        .insert(knowledgeItem)
        .values({
          type: it.type,
          title: it.title,
          body: it.body,
          attributes,
          sourceText,
          sourceLink: opts.sourceLink ?? null,
          authoredBy: opts.authoredBy ?? null,
          teamId: opts.teamId ?? null,
          visibility: opts.visibility ?? "org",
          embedding: ci.embedding,
        })
        .returning({ id: knowledgeItem.id });

      if (it.people.length > 0) {
        await tx.insert(itemPeople).values(
          it.people.map((p) => {
            const validId =
              p.resolved && p.user_id && UUID_RE.test(p.user_id)
                ? p.user_id
                : null;
            return {
              itemId: row.id,
              userId: validId,
              rawName: p.raw_name,
              relation: p.relation,
              resolved: !!validId,
            };
          }),
        );
      }

      let linkedTo: string | null = null;
      let supersededId: string | null = null;

      if (relation && ci.targetId && targetAttributes) {
        await tx.insert(itemLinks).values({
          fromId: row.id,
          toId: ci.targetId,
          relation,
        });
        linkedTo = ci.targetId;

        if (effectiveVerdict === "supersedes") {
          const supersededMetadata = JSON.stringify({
            superseded_by: row.id,
            superseded: true,
            publication_status: "superseded",
          });
          await tx
            .update(knowledgeItem)
            .set({
              attributes: sql`${knowledgeItem.attributes} || ${supersededMetadata}::jsonb`,
            })
            .where(eq(knowledgeItem.id, ci.targetId));
          supersededId = ci.targetId;
        }
      }

      out.push({
        id: row.id,
        type: it.type,
        title: it.title,
        verdict: effectiveVerdict,
        linkedTo,
        supersededId,
      });
    }

    return out;
  });
}
