import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

export type ResolutionDisposition =
  | ""
  | "resolved"
  | "mitigated"
  | "not_applicable";

export type FindingResolutionDraft = {
  disposition: ResolutionDisposition;
  note: string;
};

export type EvidenceView = {
  id: string;
  origin: "knowledge" | "raw_context";
  trust: "verified" | "unverified";
  type: string;
  title: string;
  sourceText: string;
  sourceLink: string | null;
  authorName: string | null;
  authorActive: boolean | null;
  teamName: string | null;
  createdAt: string | null;
};

export type ImpactFindingView = {
  id: string;
  category: string;
  severity: string;
  grounding: string;
  title: string;
  explanation: string;
  recommendation: string;
  affectedPeople: string[];
  affectedAreas: string[];
  evidenceIds: string[];
  requiresResolution: boolean;
};

export type PlanReviewView = {
  id: string;
  status: string;
  summary: string;
  plan: Record<string, unknown>;
  findings: ImpactFindingView[];
  evidence: EvidenceView[];
  reviewedAt: string | null;
  expiresAt: string | null;
};

const CATEGORY_LABELS: Record<string, string> = {
  hard_blocker: "Blocker bắt buộc xử lý",
  blocker: "Blocker đang mở",
  blocked_by: "Blocker đang mở",
  overlap: "Công việc chồng chéo",
  duplication: "Công việc trùng lặp",
  in_progress: "Việc đang làm dở",
  dependency: "Phụ thuộc",
  affected_people: "Người bị ảnh hưởng",
  affected_team: "Team bị ảnh hưởng",
  decision: "Quyết định liên quan",
  contradiction: "Mâu thuẫn",
  conflict: "Mâu thuẫn",
  affected_work: "Công việc bị ảnh hưởng",
  decision_constraint: "Ràng buộc quyết định",
  risk: "Rủi ro",
  missing_context: "Thiếu ngữ cảnh",
  question: "Cần làm rõ",
};

const OUTCOME_LABELS: Record<string, string> = {
  no_known_conflict: "Chưa thấy xung đột",
  needs_confirmation: "Cần xác nhận",
  needs_resolution: "Cần xử lý",
  ready: "Sẵn sàng",
};

const PLAN_FIELD_LABELS: Record<string, string> = {
  objective: "Mục tiêu",
  planned_actions: "Các bước dự kiến",
  deliverables: "Kết quả bàn giao",
  affected_areas: "Phạm vi ảnh hưởng",
  dependencies: "Phụ thuộc",
  assumptions: "Giả định",
  target_date: "Mốc dự kiến",
  people: "Người liên quan",
};

const SEVERITY_META: Record<
  string,
  { label: string; badge: string; card: string }
> = {
  critical: {
    label: "Nghiêm trọng",
    badge: "bg-red-100 text-red-800",
    card: "border-red-300 bg-red-50/40",
  },
  blocking: {
    label: "Đang chặn",
    badge: "bg-red-100 text-red-800",
    card: "border-red-300 bg-red-50/40",
  },
  high: {
    label: "Cao",
    badge: "bg-red-100 text-red-800",
    card: "border-red-300 bg-red-50/40",
  },
  warning: {
    label: "Cần chú ý",
    badge: "bg-amber-100 text-amber-800",
    card: "border-amber-300 bg-amber-50/40",
  },
  medium: {
    label: "Trung bình",
    badge: "bg-amber-100 text-amber-800",
    card: "border-amber-300 bg-amber-50/40",
  },
  low: {
    label: "Thấp",
    badge: "bg-blue-100 text-blue-800",
    card: "border-blue-200",
  },
  info: {
    label: "Thông tin",
    badge: "bg-slate-100 text-slate-700",
    card: "border-slate-200",
  },
};

function humanize(value: string): string {
  return value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
}

function displayValue(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (Array.isArray(value)) {
    const list = value.map(displayValue).filter(Boolean);
    return list.length ? list.join(" · ") : null;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const name = record.raw_name ?? record.name ?? record.title;
    const relation = record.relation;
    if (typeof name === "string") {
      return typeof relation === "string" ? `${name} (${humanize(relation)})` : name;
    }
    return JSON.stringify(value);
  }
  return String(value);
}

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function EvidenceCitation({ evidence }: { evidence: EvidenceView }) {
  const date = formatDate(evidence.createdAt);
  const canOpenSource =
    evidence.sourceLink?.startsWith("https://") ||
    evidence.sourceLink?.startsWith("http://") ||
    evidence.sourceLink?.startsWith("/");
  return (
    <div className="rounded-md border-l-2 border-slate-300 bg-white/70 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant="outline"
          className={
            evidence.trust === "unverified"
              ? "border-amber-300 bg-amber-50 text-amber-800"
              : undefined
          }
        >
          {evidence.trust === "unverified"
            ? "Ngữ cảnh chưa xác nhận"
            : "Tri thức đã ghi nhận"}
        </Badge>
        {evidence.type && <Badge variant="secondary">{evidence.type}</Badge>}
        {canOpenSource ? (
          <a
            href={evidence.sourceLink ?? undefined}
            target="_blank"
            rel="noreferrer"
            className="font-medium underline underline-offset-2"
          >
            {evidence.title}
          </a>
        ) : (
          <span className="font-medium">{evidence.title}</span>
        )}
      </div>
      {evidence.sourceText && (
        <p className="mt-1.5 whitespace-pre-wrap italic text-muted-foreground">
          “{evidence.sourceText}”
        </p>
      )}
      {evidence.origin === "raw_context" && (
        <p className="mt-1 text-amber-800">
          Chỉ dùng làm tín hiệu tư vấn; nguồn này không thể tự tạo blocker hoặc
          ràng buộc quyết định.
        </p>
      )}
      {(evidence.authorName || evidence.teamName || date) && (
        <p className="mt-1 text-muted-foreground">
          {[
            evidence.authorName
              ? `${evidence.authorName}${
                  evidence.authorActive === false ? " (đã rời tổ chức)" : ""
                }`
              : null,
            evidence.teamName,
            date,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
    </div>
  );
}

function FindingCard({
  finding,
  evidence,
  resolution,
  missing,
  disabled,
  onResolutionChange,
}: {
  finding: ImpactFindingView;
  evidence: EvidenceView[];
  resolution: FindingResolutionDraft;
  missing: boolean;
  disabled: boolean;
  onResolutionChange: (next: FindingResolutionDraft) => void;
}) {
  const severity =
    SEVERITY_META[finding.severity.toLowerCase()] ?? SEVERITY_META.info;
  const fieldId = `finding-${finding.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const isCriticalHardBlocker =
    finding.category === "hard_blocker" && finding.severity === "critical";

  return (
    <Card className={`gap-3 py-4 ${severity.card}`}>
      <CardHeader className="px-4 pb-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={severity.badge}>{severity.label}</Badge>
          <Badge variant="outline">
            {CATEGORY_LABELS[finding.category] ?? humanize(finding.category)}
          </Badge>
          <Badge variant="outline" className="text-muted-foreground">
            {finding.grounding === "evidence" ? "Có nguồn đối chiếu" : "AI suy luận"}
          </Badge>
          {finding.requiresResolution && (
            <Badge className="ml-auto bg-slate-900 text-white">Cần xác nhận</Badge>
          )}
        </div>
        <CardTitle className="mt-1 text-base leading-snug">
          {finding.title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-4 text-sm">
        <p className="leading-relaxed">{finding.explanation}</p>

        {finding.recommendation && (
          <div className="rounded-md bg-white/70 px-3 py-2">
            <span className="font-medium">Gợi ý: </span>
            {finding.recommendation}
          </div>
        )}

        {finding.affectedPeople.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">
              Có thể ảnh hưởng:
            </span>
            {finding.affectedPeople.map((person) => (
              <Badge key={person} variant="secondary">
                {person}
              </Badge>
            ))}
          </div>
        )}

        {finding.affectedAreas.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">
              Phạm vi liên quan:
            </span>
            {finding.affectedAreas.map((area) => (
              <Badge key={area} variant="outline">
                {area}
              </Badge>
            ))}
          </div>
        )}

        {evidence.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
              Xem {evidence.length} nguồn đối chiếu
            </summary>
            <div className="mt-2 space-y-2">
              {evidence.map((item) => (
                <EvidenceCitation key={item.id} evidence={item} />
              ))}
            </div>
          </details>
        )}

        {finding.requiresResolution && (
          <div
            className={`space-y-3 rounded-md border bg-white p-3 ${
              missing ? "border-red-400" : ""
            }`}
          >
            <div>
              <label htmlFor={`${fieldId}-disposition`} className="text-xs font-medium">
                Bạn đã xử lý vấn đề này thế nào?
              </label>
              <select
                id={`${fieldId}-disposition`}
                value={resolution.disposition}
                onChange={(event) =>
                  onResolutionChange({
                    ...resolution,
                    disposition: event.target.value as ResolutionDisposition,
                  })
                }
                disabled={disabled}
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
              >
                <option value="">Chọn cách xử lý…</option>
                <option value="resolved">Đã giải quyết</option>
                {!isCriticalHardBlocker && (
                  <option value="mitigated">Đã có phương án giảm thiểu</option>
                )}
                {!isCriticalHardBlocker && (
                  <option value="not_applicable">Không áp dụng</option>
                )}
              </select>
              {isCriticalHardBlocker && (
                <p className="mt-1.5 text-xs text-red-700">
                  Blocker nghiêm trọng phải được giải quyết; không thể chỉ chấp
                  nhận rủi ro hoặc đánh dấu không áp dụng.
                </p>
              )}
            </div>
            <div>
              <label htmlFor={`${fieldId}-note`} className="text-xs font-medium">
                Ghi chú xử lý
              </label>
              <Textarea
                id={`${fieldId}-note`}
                value={resolution.note}
                onChange={(event) =>
                  onResolutionChange({ ...resolution, note: event.target.value })
                }
                disabled={disabled}
                placeholder="Nêu thay đổi trong kế hoạch hoặc lý do không áp dụng…"
                className="mt-1 min-h-20 bg-background text-sm"
                aria-invalid={missing || undefined}
              />
            </div>
            {missing && (
              <p className="text-xs text-red-700" role="alert">
                Vui lòng chọn cách xử lý và ghi chú đủ rõ trước khi xác nhận.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function PlanImpactReview({
  review,
  resolutions,
  missingFindingIds,
  disabled = false,
  onResolutionChange,
}: {
  review: PlanReviewView;
  resolutions: Record<string, FindingResolutionDraft>;
  missingFindingIds: string[];
  disabled?: boolean;
  onResolutionChange: (id: string, next: FindingResolutionDraft) => void;
}) {
  const evidenceById = new Map(review.evidence.map((item) => [item.id, item]));
  const requiredCount = review.findings.filter(
    (finding) => finding.requiresResolution,
  ).length;
  const planEntries = Object.entries(review.plan)
    .map(([key, value]) => [key, displayValue(value)] as const)
    .filter((entry): entry is readonly [string, string] => entry[1] != null);

  return (
    <div className="space-y-5">
      <Card className="gap-3 py-4">
        <CardHeader className="px-4 pb-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">Hệ thống hiểu kế hoạch</CardTitle>
            {review.status && (
              <Badge variant="outline">
                {OUTCOME_LABELS[review.status] ?? humanize(review.status)}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3 px-4 text-sm">
          <p className="leading-relaxed">{review.summary}</p>
          {planEntries.length > 0 && (
            <dl className="grid gap-2 rounded-md bg-muted px-3 py-2 sm:grid-cols-2">
              {planEntries.map(([key, value]) => (
                <div key={key}>
                  <dt className="text-xs text-muted-foreground">
                    {PLAN_FIELD_LABELS[key] ?? humanize(key)}
                  </dt>
                  <dd className="mt-0.5">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {(review.reviewedAt || review.expiresAt) && (
            <p className="text-xs text-muted-foreground">
              {review.reviewedAt &&
                `Đối chiếu lúc ${formatDate(review.reviewedAt) ?? review.reviewedAt}. `}
              {review.expiresAt &&
                `Có hiệu lực đến ${formatDate(review.expiresAt) ?? review.expiresAt}.`}
            </p>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="impact-findings-heading">
        <div className="mb-3 flex flex-wrap items-baseline gap-2">
          <h2 id="impact-findings-heading" className="text-lg font-semibold">
            Tác động cần xem xét
          </h2>
          <span className="text-sm text-muted-foreground">
            {review.findings.length} phát hiện · {requiredCount} mục cần xác nhận
          </span>
        </div>

        {review.findings.length === 0 ? (
          <div className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
            Chưa thấy blocker, công việc chồng chéo hoặc ảnh hưởng trực tiếp trong
            kho tri thức hiện tại. Hãy xác nhận lại trước khi chốt việc.
          </div>
        ) : (
          <div className="space-y-3">
            {review.findings.map((finding) => (
              <FindingCard
                key={finding.id}
                finding={finding}
                evidence={finding.evidenceIds
                  .map((id) => evidenceById.get(id))
                  .filter((item): item is EvidenceView => Boolean(item))}
                resolution={resolutions[finding.id] ?? {
                  disposition: "",
                  note: "",
                }}
                missing={missingFindingIds.includes(finding.id)}
                disabled={disabled}
                onResolutionChange={(next) =>
                  onResolutionChange(finding.id, next)
                }
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
