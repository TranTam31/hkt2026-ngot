/** Viewer null nghĩa là một luồng nội bộ chỉ được đọc dữ liệu đã publish cho org. */
export type RetrievalViewerId = string | null;

export type AccessControlledRecord = {
  visibility: string;
  authoredBy: string | null;
};

export function assertRetrievalViewerId(
  viewerId: unknown,
): asserts viewerId is RetrievalViewerId {
  if (
    viewerId !== null &&
    (typeof viewerId !== "string" || viewerId.trim().length === 0)
  ) {
    throw new Error("Retrieval phải khai báo viewerId hợp lệ hoặc null (org-only).");
  }
}

/** Default-deny: org dùng chung; private chỉ đúng người tạo mới đọc được. */
export function canAccessRecord(
  record: AccessControlledRecord,
  viewerId: RetrievalViewerId,
): boolean {
  assertRetrievalViewerId(viewerId);
  if (record.visibility === "org") return true;
  return (
    record.visibility === "private" &&
    viewerId !== null &&
    record.authoredBy === viewerId
  );
}

/** Metadata cạnh chỉ được lộ khi người xem đọc được cả hai đầu mút. */
export function canExposeLinkedMetadata(
  from: AccessControlledRecord,
  to: AccessControlledRecord,
  viewerId: RetrievalViewerId,
): boolean {
  return canAccessRecord(from, viewerId) && canAccessRecord(to, viewerId);
}
