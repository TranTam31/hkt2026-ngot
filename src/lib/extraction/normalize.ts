import type { ExtractedItem } from "./schema";

const TYPE_ALIASES: Record<string, string> = {
  action: "action_item",
  todo: "action_item",
  task: "action_item",
  commitment: "action_item",
  obstacle: "blocker",
  blocked: "blocker",
  duplicate_work: "duplication",
  lesson_learned: "lesson",
  retrospective_lesson: "lesson",
  result: "outcome",
};

const REVIEW_FIELDS: Record<string, Array<[string, string]>> = {
  decision: [["reason", "decision_missing_reason"]],
  blocker: [
    ["blocked_thing", "blocker_missing_blocked_thing"],
    ["cause", "blocker_missing_cause"],
  ],
  outcome: [["result", "outcome_missing_result"]],
};

const TEMPORAL_KEYS = [
  "occurred_at",
  "effective_at",
  "effective_from",
  "effective_to",
  "due_at",
  "eta",
] as const;

// Các field này chỉ tầng domain/commit được quyền gắn. Không nhận chúng từ
// attributes_json của model hay từ prompt injection trong nguồn.
const INTERNAL_ATTRIBUTE_KEYS = [
  "schema_version",
  "extraction_model",
  "extracted_at",
  "needs_review",
  "needs_review_reasons",
  "workflow_id",
  "workflow_item_index",
  "work_intent_id",
  "commitment_state",
  "lifecycle",
  "impact_review",
  "final_text",
  "final_text_sha256",
  "final_item_ids",
  "version_reason",
  "provenance_visibility",
  "source_excerpt",
  "source_document_id",
  "source_document_version_id",
  "source_document_version",
  "publication_state",
] as const;

function snakeCase(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
}

function normalizedText(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim();
}

function sourceSpanIsGrounded(sourceSpan: string, rawText: string): boolean {
  const span = normalizedText(sourceSpan);
  const source = normalizedText(rawText);
  return Boolean(span) && source.includes(span);
}

function normalizeSeverity(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const normalized = snakeCase(value);
  if (["critical", "cao", "nghiem_trong"].includes(normalized)) return "high";
  if (["medium", "trung_binh", "vua"].includes(normalized)) return "medium";
  if (["low", "thap", "nhe"].includes(normalized)) return "low";
  return value;
}

function normalizeBoolean(value: unknown): unknown {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return value;
  const normalized = snakeCase(value);
  if (["true", "yes", "resolved", "done", "da_xong"].includes(normalized)) {
    return true;
  }
  if (["false", "no", "open", "unresolved", "chua_xong"].includes(normalized)) {
    return false;
  }
  return value;
}

function hasMeaningfulValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

export type NormalizeExtractionOptions = {
  extractedAt?: Date;
  model: string;
};

/**
 * Hậu kiểm deterministic sau structured output. Hàm không tạo thêm sự kiện nghiệp
 * vụ; nó chỉ chuẩn hóa taxonomy, gắn metadata audit và bảo đảm citation luôn trỏ
 * về raw input thật. Field thiếu được đánh dấu để hệ thống tự ưu tiên rà soát sau,
 * không ép người dùng trả lời ngay.
 */
export function normalizeExtractedItem(
  item: ExtractedItem,
  rawText: string,
  options: NormalizeExtractionOptions,
): ExtractedItem {
  const rawType = snakeCase(item.type) || "knowledge";
  const type = TYPE_ALIASES[rawType] ?? rawType;
  const sourceGrounded = sourceSpanIsGrounded(item.source_span, rawText);
  const attributes: Record<string, unknown> = { ...item.attributes };
  for (const key of INTERNAL_ATTRIBUTE_KEYS) delete attributes[key];

  if ("severity" in attributes) attributes.severity = normalizeSeverity(attributes.severity);
  if ("resolved" in attributes) attributes.resolved = normalizeBoolean(attributes.resolved);

  const reviewReasons = new Set<string>();
  if ("_raw" in attributes) reviewReasons.add("attributes_json_invalid");
  if (!sourceGrounded) reviewReasons.add("source_span_not_exact");

  for (const key of TEMPORAL_KEYS) {
    const value = attributes[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string" && typeof value !== "number") {
      delete attributes[key];
      reviewReasons.add(`${key}_invalid`);
      continue;
    }
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) {
      delete attributes[key];
      reviewReasons.add(`${key}_invalid`);
      continue;
    }
    attributes[key] = new Date(timestamp).toISOString();
  }

  const effectiveFrom = attributes.effective_from;
  const effectiveTo = attributes.effective_to;
  if (
    typeof effectiveFrom === "string" &&
    typeof effectiveTo === "string" &&
    new Date(effectiveTo).getTime() < new Date(effectiveFrom).getTime()
  ) {
    delete attributes.effective_to;
    reviewReasons.add("effective_range_invalid");
  }

  for (const [field, reason] of REVIEW_FIELDS[type] ?? []) {
    if (!hasMeaningfulValue(attributes[field])) reviewReasons.add(reason);
  }
  if (
    type === "action_item" &&
    !item.people.some((person) => person.relation === "owner")
  ) {
    reviewReasons.add("action_item_missing_owner");
  }

  attributes.schema_version = `${type}.v1`;
  attributes.extraction_model = options.model;
  attributes.extracted_at = (options.extractedAt ?? new Date()).toISOString();
  attributes.needs_review = reviewReasons.size > 0;
  if (reviewReasons.size > 0) {
    attributes.needs_review_reasons = [...reviewReasons];
  } else {
    delete attributes.needs_review_reasons;
  }

  return {
    ...item,
    type,
    title: item.title.trim(),
    body: item.body.trim(),
    attributes,
    // Giữ output để audit lý do loại; extract() sẽ tự bỏ candidate không grounded.
    // Không thay bằng toàn bộ raw vì như vậy có thể công bố ngữ cảnh ngoài item.
    source_span: item.source_span.trim(),
  };
}
