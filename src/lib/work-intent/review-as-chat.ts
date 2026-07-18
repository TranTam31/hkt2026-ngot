/**
 * Cầu nối /plan → chat: chạy reviewPlan (rà tác động sâu) rồi ĐÓNG GÓI kết quả
 * về ĐÚNG format mà luồng chat/RAG đang dùng — { answer: markdown, sources } —
 * để render giống hệt một câu trả lời chat bình thường (markdown + pill [Nguồn N]).
 */
import { reviewPlan } from "./review";
import { currentActorFromUser, getWorkIntentRoster } from "./context";
import type { CurrentUser } from "@/lib/auth/session";
import type { EvidenceRef, ImpactFinding, ReviewBundle } from "./contracts";

// Trùng shape với RetrievedChunk/UISource của luồng chat để UI tái dùng.
export type PlanChatSource = {
  id: string;
  type: string;
  title: string;
  sourceText: string;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
};

export type PlanChatResult = {
  answer: string;
  sources: PlanChatSource[];
  found: boolean;
};

const CATEGORY_LABEL: Record<string, string> = {
  hard_blocker: "Blocker cứng",
  dependency: "Phụ thuộc",
  overlap: "Trùng việc",
  conflict: "Xung đột",
  affected_work: "Ảnh hưởng việc khác",
  decision_constraint: "Ràng buộc quyết định",
  risk: "Rủi ro",
  missing_context: "Thiếu thông tin",
};

const SEVERITY_ICON: Record<string, string> = {
  critical: "🔴",
  warning: "🟠",
  info: "🔵",
};

const OUTCOME_HEADER: Record<string, string> = {
  no_known_conflict: "✅ **Chưa thấy xung đột có căn cứ**",
  needs_confirmation: "⚠️ **Cần xác nhận vài điểm trước khi chốt**",
  needs_resolution: "🛑 **Cần xử lý trước khi chốt**",
};

function evidenceToSource(e: EvidenceRef): PlanChatSource {
  return {
    id: e.id,
    type: e.type,
    title: e.title,
    sourceText: e.source_text,
    createdAt: e.created_at,
    authorName: e.author?.name ?? null,
    authorActive: e.author?.active ?? null,
  };
}

/**
 * Biến ReviewBundle thành markdown + sources. Mỗi finding trích [Nguồn N] theo
 * chỉ số 1-based của evidence trong bundle → khớp pill của chat UI.
 */
function renderFinding(
  finding: ImpactFinding,
  indexById: Map<string, number>,
): string {
  const icon = SEVERITY_ICON[finding.severity] ?? "•";
  const label = CATEGORY_LABEL[finding.category] ?? finding.category;
  const cites = finding.evidence_ids
    .map((id) => indexById.get(id))
    .filter((n): n is number => typeof n === "number")
    .map((n) => `[Nguồn ${n}]`)
    .join(" ");

  const lines = [
    `### ${icon} ${label}${finding.requires_resolution ? " — *phải xử lý trước khi chốt*" : ""}`,
    ``,
    `**${finding.summary}**`,
    ``,
    finding.impact,
    ``,
    `**Gợi ý:** ${finding.suggestion}`,
  ];
  if (finding.affected_people.length > 0) {
    lines.push(``, `*Liên quan: ${finding.affected_people.join(", ")}*`);
  }
  if (cites) lines.push(``, `Dẫn chứng: ${cites}`);
  return lines.join("\n");
}

function bundleToMarkdown(
  bundle: ReviewBundle,
  indexById: Map<string, number>,
): string {
  const { review } = bundle;

  const parts: string[] = [
    OUTCOME_HEADER[review.outcome] ?? review.outcome,
    ``,
    review.summary,
  ];

  if (review.plan.objective) {
    parts.push(``, `**Mục tiêu đã hiểu:** ${review.plan.objective}`);
  }

  if (review.findings.length === 0) {
    parts.push(
      ``,
      "Không phát hiện điểm nào cần lưu ý dựa trên tri thức hiện có. Bạn có thể tiếp tục — nhưng đây không phải bảo đảm tuyệt đối.",
    );
  } else {
    parts.push(``, `---`);
    for (const f of review.findings) {
      parts.push(``, renderFinding(f, indexById));
    }
  }

  parts.push(
    ``,
    `---`,
    ``,
    "*Đây là cảnh báo dựa trên tri thức đã ghi nhận, không phải bảo đảm tuyệt đối. Quyết định cuối vẫn thuộc về bạn.*",
  );
  return parts.join("\n");
}

/**
 * Chạy rà tác động cho một câu /plan và trả về dạng chat.
 * Chỉ đính kèm sources là evidence THỰC SỰ được finding trích dẫn (giống RAG:
 * không có finding có dẫn chứng → không kèm nguồn).
 */
export async function reviewPlanAsChat(
  proposalText: string,
  user: CurrentUser,
): Promise<PlanChatResult> {
  const actor = currentActorFromUser(user);
  const roster = await getWorkIntentRoster();
  const bundle = await reviewPlan({ proposalText, actor, roster });

  // Chỉ giữ evidence được ít nhất một finding trích dẫn (giống RAG). Đánh index
  // 1-based trên CHÍNH danh sách đã lọc để [Nguồn N] khớp đúng với pill sources[N-1].
  const citedIds = new Set(
    bundle.review.findings.flatMap((f) => f.evidence_ids),
  );
  const citedEvidence = bundle.evidence.filter((e) => citedIds.has(e.id));
  const indexById = new Map(citedEvidence.map((e, i) => [e.id, i + 1]));

  const answer = bundleToMarkdown(bundle, indexById);
  const sources = citedEvidence.map(evidenceToSource);

  return { answer, sources, found: true };
}
