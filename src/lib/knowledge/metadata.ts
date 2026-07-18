export const CANONICAL_ORIGIN = "expert_curated" as const;
export const CANONICAL_AUTHORITY = "canonical" as const;
export const CANONICAL_PUBLICATION_STATUS = "published" as const;

export type CanonicalMetadata = {
  sourceTitle: string;
  domain: string;
  effectiveDate?: string | null;
  tags?: string[];
  verifiedBy: string;
  verifiedAt?: string;
  version?: number;
};

const SERVER_OWNED_KEYS = new Set([
  "knowledge_origin",
  "authority_status",
  "verification_status",
  "publication_status",
  "verified_by",
  "verified_at",
  "canonical_version",
  "superseded",
  "superseded_by",
  "curation_approval_id",
]);

/**
 * Các nhãn thẩm quyền chỉ được server cấp. Capture thông thường không thể tự
 * nhận là nguồn chuẩn bằng cách chèn key vào attributes từ browser/LLM.
 */
export function stripServerOwnedKnowledgeMetadata(
  attributes: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(attributes).filter(([key]) => !SERVER_OWNED_KEYS.has(key)),
  );
}

export function withCanonicalMetadata(
  attributes: Record<string, unknown>,
  metadata: CanonicalMetadata,
): Record<string, unknown> {
  const clean = stripServerOwnedKnowledgeMetadata(attributes);
  return {
    ...clean,
    knowledge_origin: CANONICAL_ORIGIN,
    authority_status: CANONICAL_AUTHORITY,
    verification_status: "verified",
    publication_status: CANONICAL_PUBLICATION_STATUS,
    source_title: metadata.sourceTitle,
    domain: metadata.domain,
    effective_date: metadata.effectiveDate || null,
    tags: metadata.tags ?? [],
    verified_by: metadata.verifiedBy,
    verified_at: metadata.verifiedAt ?? new Date().toISOString(),
    canonical_version: metadata.version ?? 1,
    superseded: false,
  };
}

export function isCanonicalKnowledge(
  attributes: Record<string, unknown> | null | undefined,
): boolean {
  return (
    attributes?.knowledge_origin === CANONICAL_ORIGIN &&
    attributes?.authority_status === CANONICAL_AUTHORITY &&
    attributes?.publication_status === CANONICAL_PUBLICATION_STATUS
  );
}

/** Có nguồn gốc canonical kể cả khi phiên bản đã hết hiệu lực. */
export function hasCanonicalAuthority(
  attributes: Record<string, unknown> | null | undefined,
): boolean {
  return (
    attributes?.knowledge_origin === CANONICAL_ORIGIN &&
    attributes?.authority_status === CANONICAL_AUTHORITY
  );
}
