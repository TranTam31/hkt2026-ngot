import { and, eq, ne, or, type SQL } from "drizzle-orm";
import { sourceDocuments } from "@/lib/db/schema";

export type SourceDocumentAccessFacts = {
  visibility: string;
  authoredBy: string | null;
  lifecycleState: string;
  processingState: string;
};

/**
 * Quy tắc ACL duy nhất cho nguồn thô.
 *
 * Fail closed với visibility/state lạ: một document chỉ đọc được khi đang active,
 * không failed, và là org hoặc private do đúng viewer sở hữu.
 */
export function canViewerAccessSourceDocument(
  document: SourceDocumentAccessFacts,
  viewerId: string,
): boolean {
  if (!viewerId.trim()) return false;
  if (document.lifecycleState !== "active" || document.processingState === "failed") {
    return false;
  }
  return (
    document.visibility === "org" ||
    (document.visibility === "private" && document.authoredBy === viewerId)
  );
}

function requireViewerId(viewerId: string): string {
  const normalized = viewerId.trim();
  if (!normalized) {
    throw new SourceDocumentAccessError();
  }
  return normalized;
}

/**
 * Dùng condition này ngay trong SQL, trước khi lấy raw text/embedding ra khỏi DB.
 * Child rows (version/chunk) phải join ngược source_documents rồi dùng cùng rule.
 */
export function accessibleSourceDocumentCondition(viewerId: string): SQL {
  const viewer = requireViewerId(viewerId);
  const visibility = or(
    eq(sourceDocuments.visibility, "org"),
    and(
      eq(sourceDocuments.visibility, "private"),
      eq(sourceDocuments.authoredBy, viewer),
    ),
  );

  // `or` chỉ có thể trả undefined khi không có argument; ở đây luôn có hai nhánh.
  if (!visibility) throw new SourceDocumentAccessError();
  const condition = and(
    visibility,
    eq(sourceDocuments.lifecycleState, "active"),
    ne(sourceDocuments.processingState, "failed"),
  );
  if (!condition) throw new SourceDocumentAccessError();
  return condition;
}

/** Không phân biệt "không tồn tại" và "không có quyền" để tránh dò ID tài liệu. */
export class SourceDocumentAccessError extends Error {
  constructor() {
    super("Không tìm thấy tài liệu nguồn.");
    this.name = "SourceDocumentAccessError";
  }
}
