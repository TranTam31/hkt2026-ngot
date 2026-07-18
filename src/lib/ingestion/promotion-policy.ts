/**
 * Promotion is the only boundary where unverified/private context may become
 * canonical organizational knowledge. Keep this policy deterministic so HTTP
 * routes, background jobs and tests all fail closed in the same way.
 */

const PRIVATE_PROVENANCE_KEYS = new Set([
  "source_name",
  "source_kind",
  "source_locator",
  "source_excerpt",
  "source_document_id",
  "source_document_version_id",
  "source_document_version",
  "source_link",
  "original_filename",
  "message_id",
  "thread_id",
]);

export function assertExplicitPublication(
  selectedItemCount: number,
  publishConfirmed: boolean,
): void {
  if (selectedItemCount > 0 && !publishConfirmed) {
    throw new Error(
      "Cần xác nhận rõ trước khi công bố candidate thành tri thức tổ chức.",
    );
  }
}

/**
 * Chỉ đoạn nguồn nguyên văn gắn với candidate đã được chọn mới đi qua ranh giới
 * publish. Toàn bộ document, tên file và locator vẫn nằm sau ACL của raw source.
 */
export function publicCandidateSourceText(input: {
  source_span: string;
}): string {
  const sourceSpan = input.source_span.trim();
  if (sourceSpan) return sourceSpan;
  throw new Error("Candidate công bố phải có trích dẫn nguồn nguyên văn.");
}

/** Remove pointers that could identify or reveal a private raw source. */
export function stripPrivateProvenance(
  attributes: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(attributes).filter(
      ([key]) =>
        !PRIVATE_PROVENANCE_KEYS.has(key) &&
        !key.startsWith("raw_") &&
        !key.startsWith("private_source_"),
    ),
  );
}
