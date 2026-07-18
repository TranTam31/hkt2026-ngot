"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type {
  EvidenceRef,
  ImpactFinding,
  PlanProfile,
  PlanReview,
  Resolution,
} from "@/lib/work-intent/contracts";
import {
  PlanImpactReview,
  type EvidenceView,
  type FindingResolutionDraft,
  type ImpactFindingView,
  type PlanReviewView,
} from "./impact-review";
import { WorkIntentStepper } from "./stepper";

type ReviewApiShape = Partial<PlanReview> & {
  id?: string;
  status?: string;
  summary?: string;
  plan?: PlanProfile;
  findings?: ImpactFinding[];
  evidence?: EvidenceRef[];
  reviewedAt?: string;
  expiresAt?: string;
};

type ReviewResponse = {
  reviewToken: string;
  review: ReviewApiShape;
  evidence?: EvidenceRef[];
  expiresAt?: string;
};

type ConfirmResponse = {
  ready: boolean;
  confirmationToken?: string;
  missing?: unknown[];
};

type FinalizeResponse = {
  saved: unknown;
  intentId: string;
  workflowId: string;
};

type FinalizeSuccess = FinalizeResponse & { savedCount: number | null };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function booleanValue(value: unknown): boolean {
  return value === true;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      const record = asRecord(item);
      return stringValue(
        record.name ??
          record.raw_name ??
          record.display_name ??
          record.title ??
          record.id,
      );
    })
    .filter(Boolean);
}

function personName(value: unknown): string | null {
  if (typeof value === "string" && value) return value;
  const record = asRecord(value);
  return (
    stringValue(
      record.name ?? record.raw_name ?? record.display_name ?? record.email,
    ) || null
  );
}

function normalizeEvidence(value: unknown): EvidenceView | null {
  const record = asRecord(value);
  const id = stringValue(record.id ?? record.knowledge_item_id);
  if (!id) return null;
  const author = asRecord(record.author);
  const team = asRecord(record.team);
  return {
    id,
    origin:
      record.origin === "raw_context" ? "raw_context" : "knowledge",
    trust:
      record.trust === "unverified" ? "unverified" : "verified",
    type: stringValue(record.type),
    title: stringValue(record.title, "Tri thức liên quan"),
    sourceText: stringValue(record.source_text ?? record.sourceText ?? record.body),
    sourceLink:
      stringValue(record.source_link ?? record.sourceLink) || null,
    authorName: personName(record.author ?? record.author_name ?? record.authorName),
    authorActive:
      typeof author.active === "boolean" ? author.active : null,
    teamName:
      personName(team) ??
      personName(record.team_name ?? record.teamName),
    createdAt:
      stringValue(record.created_at ?? record.createdAt ?? record.date) || null,
  };
}

function normalizeFinding(value: unknown, index: number): ImpactFindingView {
  const record = asRecord(value);
  const summary = stringValue(record.summary ?? record.title);
  const impact = stringValue(
    record.impact ?? record.explanation ?? record.grounding,
  );
  return {
    id: stringValue(record.id, `finding-${index + 1}`),
    category: stringValue(record.category ?? record.kind, "risk"),
    severity: stringValue(record.severity, "info"),
    grounding: stringValue(record.grounding, "inference"),
    title: summary || `Phát hiện ${index + 1}`,
    explanation: impact || summary || "Cần xem lại tác động của kế hoạch.",
    recommendation: stringValue(
      record.suggestion ?? record.recommendation ?? record.suggested_action,
    ),
    affectedPeople: stringArray(
      record.affected_people ?? record.affectedPeople,
    ),
    affectedAreas: stringArray(record.affected_areas ?? record.affectedAreas),
    evidenceIds: stringArray(record.evidence_ids ?? record.evidenceIds),
    requiresResolution: booleanValue(
      record.requires_resolution ?? record.requiresResolution,
    ),
  };
}

function normalizeReview(
  value: ReviewApiShape,
  wrapperEvidence: EvidenceRef[] = [],
  wrapperExpiresAt?: string,
): PlanReviewView {
  const record = asRecord(value);
  const plan = asRecord(record.plan);
  const findings = Array.isArray(record.findings)
    ? record.findings.map(normalizeFinding)
    : [];
  const evidenceInput = Array.isArray(record.evidence)
    ? record.evidence
    : wrapperEvidence;
  const evidence = Array.isArray(evidenceInput)
    ? evidenceInput
        .map(normalizeEvidence)
        .filter((item): item is EvidenceView => item != null)
    : [];
  const objective = stringValue(plan.objective);
  const fallbackSummary = objective
    ? `Mục tiêu: ${objective}`
    : "Kế hoạch đã được cấu trúc và đối chiếu với kho tri thức.";

  return {
    id: stringValue(record.id ?? record.review_id),
    status: stringValue(
      record.outcome ?? record.status,
      findings.length ? "cần xem xét" : "sẵn sàng",
    ),
    summary: stringValue(record.summary, fallbackSummary),
    plan,
    findings,
    evidence,
    reviewedAt:
      stringValue(record.reviewedAt ?? record.reviewed_at) || null,
    expiresAt:
      stringValue(record.expiresAt ?? record.expires_at ?? wrapperExpiresAt) ||
      null,
  };
}

async function responseJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return asRecord(await response.json());
  } catch {
    return {};
  }
}

function errorMessage(data: Record<string, unknown>, fallback: string): string {
  return stringValue(data.error ?? data.message, fallback);
}

function missingDetails(value: unknown): { ids: string[]; messages: string[] } {
  if (!Array.isArray(value)) return { ids: [], messages: [] };
  const ids: string[] = [];
  const messages: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      ids.push(item);
      continue;
    }
    const record = asRecord(item);
    const id = stringValue(record.finding_id ?? record.findingId ?? record.id);
    const message = stringValue(record.message ?? record.reason);
    if (id) ids.push(id);
    if (message) messages.push(message);
  }
  return { ids, messages };
}

function savedCount(saved: unknown): number | null {
  if (Array.isArray(saved)) return saved.length;
  if (typeof saved === "number" && Number.isFinite(saved)) return saved;
  const record = asRecord(saved);
  const count = record.count;
  return typeof count === "number" && Number.isFinite(count) ? count : null;
}

export function PlanWorkflow({
  onBusyChange,
}: {
  onBusyChange?: (busy: boolean) => void;
}) {
  const [proposal, setProposal] = useState("");
  const [reviewToken, setReviewToken] = useState<string | null>(null);
  const [review, setReview] = useState<PlanReviewView | null>(null);
  const [resolutions, setResolutions] = useState<
    Record<string, FindingResolutionDraft>
  >({});
  const [confirmationToken, setConfirmationToken] = useState<string | null>(null);
  const [success, setSuccess] = useState<FinalizeSuccess | null>(null);
  const [missingFindingIds, setMissingFindingIds] = useState<string[]>([]);
  const [missingMessages, setMissingMessages] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  const requiredFindings = useMemo(
    () => review?.findings.filter((finding) => finding.requiresResolution) ?? [],
    [review],
  );
  const completedResolutionCount = requiredFindings.filter((finding) => {
    const resolution = resolutions[finding.id];
    return Boolean(resolution?.disposition && resolution.note.trim());
  }).length;
  const allResolutionsComplete =
    review != null && completedResolutionCount === requiredFindings.length;
  const currentStep = confirmationToken
    ? 4
    : review
      ? allResolutionsComplete
        ? 3
        : 2
      : 1;
  const busy = reviewing || confirming || finalizing;

  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  function resetAfterProposalChange() {
    setReviewToken(null);
    setReview(null);
    setResolutions({});
    setConfirmationToken(null);
    setSuccess(null);
    setMissingFindingIds([]);
    setMissingMessages([]);
    setError(null);
  }

  function handleProposalChange(next: string) {
    if (review || reviewToken || confirmationToken || success) {
      resetAfterProposalChange();
    }
    setProposal(next);
  }

  async function handleReview() {
    const cleanProposal = proposal.trim();
    if (!cleanProposal) return;
    setReviewing(true);
    setError(null);
    setSuccess(null);
    setMissingFindingIds([]);
    setMissingMessages([]);
    try {
      const response = await fetch("/api/capture/plan/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposal: cleanProposal }),
      });
      const data = await responseJson(response);
      if (!response.ok) {
        throw new Error(errorMessage(data, "Không thể kiểm tra kế hoạch."));
      }
      const typed = data as unknown as ReviewResponse;
      if (!typed.reviewToken || !typed.review) {
        throw new Error("Phản hồi kiểm tra kế hoạch chưa đầy đủ.");
      }
      const normalized = normalizeReview(
        typed.review,
        typed.evidence,
        typed.expiresAt,
      );
      setReviewToken(typed.reviewToken);
      setReview(normalized);
      setResolutions(
        Object.fromEntries(
          normalized.findings
            .filter((finding) => finding.requiresResolution)
            .map((finding) => [
              finding.id,
              { disposition: "", note: "" } satisfies FindingResolutionDraft,
            ]),
        ),
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Lỗi không xác định.",
      );
    } finally {
      setReviewing(false);
    }
  }

  async function handleConfirm() {
    if (!review || !reviewToken || !allResolutionsComplete) return;
    setConfirming(true);
    setError(null);
    setMissingFindingIds([]);
    setMissingMessages([]);
    try {
      const resolutionPayload = requiredFindings.map((finding) => ({
        finding_id: finding.id,
        disposition: resolutions[finding.id].disposition,
        note: resolutions[finding.id].note.trim(),
      })) as Resolution[];
      const response = await fetch("/api/capture/plan/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposal: proposal.trim(),
          reviewToken,
          resolutions: resolutionPayload,
        }),
      });
      const data = await responseJson(response);
      const missing = missingDetails(data.missing);
      if (!response.ok) {
        setMissingFindingIds(missing.ids);
        setMissingMessages(missing.messages);
        throw new Error(errorMessage(data, "Không thể xác nhận kế hoạch."));
      }
      const typed = data as unknown as ConfirmResponse;
      const responseMissing = missingDetails(typed.missing);
      if (!typed.ready || !typed.confirmationToken) {
        setMissingFindingIds(responseMissing.ids);
        setMissingMessages(responseMissing.messages);
        setError(
          "Kế hoạch vẫn còn vấn đề cần xử lý. Hãy cập nhật ghi chú hoặc sửa lại dự định rồi kiểm tra lại.",
        );
        return;
      }
      setConfirmationToken(typed.confirmationToken);
      await finalizeWithToken(typed.confirmationToken);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Lỗi không xác định.",
      );
    } finally {
      setConfirming(false);
    }
  }

  async function finalizeWithToken(token: string) {
    if (!token || !proposal.trim()) return;
    setFinalizing(true);
    setError(null);
    try {
      const response = await fetch("/api/capture/plan/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposal: proposal.trim(),
          confirmationToken: token,
        }),
      });
      const data = await responseJson(response);
      if (!response.ok) {
        throw new Error(errorMessage(data, "Không thể chốt và lưu kế hoạch."));
      }
      const typed = data as unknown as FinalizeResponse;
      if (!typed.intentId || !typed.workflowId) {
        throw new Error("Phản hồi lưu kế hoạch chưa đầy đủ.");
      }
      setSuccess({ ...typed, savedCount: savedCount(typed.saved) });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Lỗi không xác định.",
      );
    } finally {
      setFinalizing(false);
    }
  }

  function startAgain() {
    setProposal("");
    resetAfterProposalChange();
  }

  return (
    <div className="space-y-6">
      <WorkIntentStepper currentStep={currentStep} />

      <section aria-labelledby="proposal-heading" className="space-y-3">
        <div>
          <h2 id="proposal-heading" className="text-lg font-semibold">
            1. Mô tả dự định của bạn
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Nêu mục tiêu, các bước sẽ làm, phạm vi, người liên quan và mốc dự kiến.
            Nội dung này mới là bản nháp, chưa được ghi vào kho tri thức.
          </p>
        </div>
        <label htmlFor="work-intent-proposal" className="sr-only">
          Nội dung kế hoạch dự kiến
        </label>
        <Textarea
          id="work-intent-proposal"
          value={proposal}
          onChange={(event) => handleProposalChange(event.target.value)}
          placeholder="VD: Tôi sẽ đổi nhà cung cấp catering, nhờ team Vận hành xác nhận số lượng trước thứ Sáu và gửi hợp đồng cho Finance…"
          className="min-h-40 text-sm"
          disabled={busy || Boolean(success)}
        />
        {review && (
          <p className="text-xs text-amber-700">
            Nếu sửa nội dung trên, kết quả đối chiếu và xác nhận hiện tại sẽ được
            đặt lại để tránh dùng ngữ cảnh cũ.
          </p>
        )}
        {!review && !success && (
          <Button
            type="button"
            onClick={handleReview}
            disabled={reviewing || !proposal.trim()}
          >
            {reviewing ? "Đang đối chiếu kho tri thức…" : "Kiểm tra kế hoạch"}
          </Button>
        )}
      </section>

      {review && !success && (
        <>
          <PlanImpactReview
            review={review}
            resolutions={resolutions}
            missingFindingIds={missingFindingIds}
            disabled={busy || Boolean(confirmationToken)}
            onResolutionChange={(id, next) => {
              setResolutions((current) => ({ ...current, [id]: next }));
              setMissingFindingIds((current) =>
                current.filter((findingId) => findingId !== id),
              );
              setError(null);
            }}
          />

          {!confirmationToken && (
            <section
              aria-labelledby="confirmation-heading"
              className="rounded-xl border bg-muted/30 p-4"
            >
              <h2 id="confirmation-heading" className="font-semibold">
                3. Xác nhận đã xử lý các vấn đề
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {requiredFindings.length === 0
                  ? "Không có mục bắt buộc, nhưng hệ thống vẫn cần xác nhận kết quả đối chiếu còn hiệu lực."
                  : `Đã điền ${completedResolutionCount}/${requiredFindings.length} mục cần xác nhận.`}
              </p>
              <Button
                type="button"
                className="mt-3"
                onClick={handleConfirm}
                disabled={confirming || !allResolutionsComplete}
              >
                {confirming || finalizing
                  ? "Đang xác nhận và lưu…"
                  : "Xác nhận và lưu vào kho"}
              </Button>
              {!allResolutionsComplete && requiredFindings.length > 0 && (
                <p className="mt-2 text-xs text-amber-700">
                  Hãy chọn cách xử lý và thêm ghi chú cho tất cả mục bắt buộc.
                </p>
              )}
            </section>
          )}
        </>
      )}

      {confirmationToken && !success && (
        <section aria-labelledby="final-heading" className="space-y-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="final-heading" className="text-lg font-semibold">
                4. Lưu cam kết đã xác nhận
              </h2>
              <Badge className="bg-green-100 text-green-800">
                Đã qua kiểm tra
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Nội dung đã review được giữ nguyên; AI tự cấu trúc hóa và tích hợp
              vào kho, không cần bạn viết lại.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => finalizeWithToken(confirmationToken)}
            disabled={finalizing}
          >
            {finalizing ? "Đang cấu trúc & lưu…" : "Thử lưu lại"}
          </Button>
        </section>
      )}

      {error && (
        <div
          className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700"
          role="alert"
          aria-live="assertive"
        >
          {error}
          {missingMessages.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {missingMessages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {busy && (
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
          Hệ thống đang xử lý. Vui lòng giữ nguyên trang này…
        </p>
      )}

      {success && (
        <Card className="gap-3 border-green-200 bg-green-50 py-5">
          <CardHeader className="px-5 pb-0">
            <CardTitle className="text-base text-green-900">
              Đã chốt và tích hợp vào kho tri thức
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 px-5 text-sm text-green-900">
            <p>
              Cam kết đã được xử lý thành tri thức có cấu trúc
              {success.savedCount != null
                ? ` (${success.savedCount} mẩu được lưu)`
                : ""}
              . Người khác có thể dùng ngữ cảnh này khi kiểm tra kế hoạch liên quan.
            </p>
            <p className="text-xs text-green-800">
              Mã intent: {success.intentId} · Mã luồng: {success.workflowId}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <a href="/dashboard">Xem dashboard</a>
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={startAgain}>
                Kiểm tra kế hoạch khác
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
