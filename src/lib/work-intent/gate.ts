import {
  PlanReviewSchema,
  ResolutionSchema,
  type PlanReview,
  type Resolution,
} from "./contracts";

export type GateMissingReason =
  | "invalid_resolution"
  | "duplicate_resolution"
  | "unknown_finding"
  | "missing_resolution"
  | "critical_hard_blocker_must_be_resolved";

export type GateMissing = {
  finding_id: string | null;
  reason: GateMissingReason;
  message: string;
};

export type ConfirmationGateResult = {
  ready: boolean;
  missing: GateMissing[];
};

function rawFindingId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const id = (value as Record<string, unknown>).finding_id;
  return typeof id === "string" && id.trim() ? id : null;
}

/**
 * Kiểm tra điều kiện trước khi cho phép chốt cam kết. Không tin cờ boolean từ
 * client: gate luôn tính lại từ review đã validate và toàn bộ resolution gửi lên.
 */
export function evaluateConfirmationGate(
  reviewInput: PlanReview | unknown,
  resolutionsInput: Resolution[] | unknown,
): ConfirmationGateResult {
  const review = PlanReviewSchema.parse(reviewInput);
  const missing: GateMissing[] = [];
  const knownFindings = new Map(review.findings.map((finding) => [finding.id, finding]));
  const resolutions = new Map<string, Resolution>();

  if (!Array.isArray(resolutionsInput)) {
    return {
      ready: false,
      missing: [
        {
          finding_id: null,
          reason: "invalid_resolution",
          message: "Danh sách cách xử lý không hợp lệ.",
        },
      ],
    };
  }

  for (const raw of resolutionsInput) {
    const parsed = ResolutionSchema.safeParse(raw);
    if (!parsed.success) {
      missing.push({
        finding_id: rawFindingId(raw),
        reason: "invalid_resolution",
        message: "Mỗi cách xử lý phải có disposition hợp lệ và ghi chú không trống.",
      });
      continue;
    }

    const resolution = parsed.data;
    if (!knownFindings.has(resolution.finding_id)) {
      missing.push({
        finding_id: resolution.finding_id,
        reason: "unknown_finding",
        message: "Cách xử lý tham chiếu một finding không có trong bản review.",
      });
      continue;
    }
    if (resolutions.has(resolution.finding_id)) {
      missing.push({
        finding_id: resolution.finding_id,
        reason: "duplicate_resolution",
        message: "Một finding chỉ được có một cách xử lý cuối cùng.",
      });
      continue;
    }
    resolutions.set(resolution.finding_id, resolution);
  }

  for (const finding of review.findings) {
    // Chỉ blocker cứng mới được phép chặn bước finalize. `requires_resolution` từ
    // payload/model không thể biến risk/dependency tư vấn thành một form bắt buộc.
    if (finding.category !== "hard_blocker" || !finding.requires_resolution) continue;
    const resolution = resolutions.get(finding.id);
    if (!resolution) {
      missing.push({
        finding_id: finding.id,
        reason: "missing_resolution",
        message: `Chưa xác nhận cách xử lý: ${finding.summary}`,
      });
      continue;
    }

    if (
      finding.category === "hard_blocker" &&
      finding.severity === "critical" &&
      resolution.disposition !== "resolved"
    ) {
      missing.push({
        finding_id: finding.id,
        reason: "critical_hard_blocker_must_be_resolved",
        message: "Blocker cứng mức critical phải được giải quyết, không thể chỉ giảm thiểu hoặc bỏ qua.",
      });
    }
  }

  return { ready: missing.length === 0, missing };
}
