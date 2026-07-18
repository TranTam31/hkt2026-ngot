"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReviewBundle, ImpactFinding, EvidenceRef } from "@/lib/work-intent/contracts";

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

const SEVERITY_STYLE: Record<string, string> = {
  critical: "border-red-300 bg-red-50 text-red-800",
  warning: "border-amber-300 bg-amber-50 text-amber-800",
  info: "border-sky-300 bg-sky-50 text-sky-800",
};

const OUTCOME_TEXT: Record<string, string> = {
  no_known_conflict: "✅ Chưa thấy xung đột có căn cứ",
  needs_confirmation: "⚠️ Cần xác nhận vài điểm",
  needs_resolution: "🛑 Cần xử lý trước khi chốt",
};

function FindingCard({
  finding,
  evidence,
}: {
  finding: ImpactFinding;
  evidence: EvidenceRef[];
}) {
  const cited = evidence.filter((e) => finding.evidence_ids.includes(e.id));
  return (
    <div className={`rounded-lg border p-4 ${SEVERITY_STYLE[finding.severity] ?? ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{CATEGORY_LABEL[finding.category] ?? finding.category}</Badge>
        <span className="text-xs font-medium uppercase">{finding.severity}</span>
        {finding.requires_resolution && (
          <span className="text-xs font-semibold">• phải xử lý trước khi chốt</span>
        )}
        <span className="ml-auto text-xs opacity-70">
          {finding.grounding === "evidence" ? "có dẫn chứng" : "suy luận"}
        </span>
      </div>
      <p className="mt-2 font-medium">{finding.summary}</p>
      <p className="mt-1 text-sm">{finding.impact}</p>
      <p className="mt-2 text-sm">
        <span className="font-semibold">Gợi ý:</span> {finding.suggestion}
      </p>
      {finding.affected_people.length > 0 && (
        <p className="mt-2 text-xs">Liên quan: {finding.affected_people.join(", ")}</p>
      )}
      {cited.length > 0 && (
        <div className="mt-3 space-y-1 border-t pt-2">
          {cited.map((e) => (
            <div key={e.id} className="text-xs opacity-80">
              <span className="font-semibold">[{e.type}]</span> {e.title}
              {e.author ? ` — ${e.author.name}` : ""}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export function PlanReviewUI({ actorName }: { actorName: string }) {
  const [proposal, setProposal] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<ReviewBundle | null>(null);

  async function review() {
    if (proposal.trim().length < 10) {
      setError("Viết chi tiết hơn một chút (ít nhất 10 ký tự).");
      return;
    }
    setLoading(true);
    setError(null);
    setBundle(null);
    try {
      const res = await fetch("/api/plan/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposal }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi rà tác động.");
      setBundle(data as ReviewBundle);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định.");
    } finally {
      setLoading(false);
    }
  }

  const review_ = bundle?.review;

  return (
    <div className="space-y-4">
      <Textarea
        value={proposal}
        onChange={(e) => setProposal(e.target.value)}
        placeholder={`Ví dụ: Mình (${actorName}) định dùng phòng lab GPU cuối tuần này để train model cho track RAG, xong trước thứ 6.`}
        rows={5}
        disabled={loading}
      />
      <div className="flex items-center gap-3">
        <Button onClick={review} disabled={loading}>
          {loading ? "Đang rà tác động…" : "Rà tác động"}
        </Button>
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>

      {review_ && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {OUTCOME_TEXT[review_.outcome] ?? review_.outcome}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{review_.summary}</p>

            {review_.plan.objective && (
              <div className="rounded-md bg-muted/50 p-3 text-sm">
                <span className="font-semibold">Mục tiêu: </span>
                {review_.plan.objective}
              </div>
            )}

            {review_.findings.length === 0 ? (
              <p className="text-sm">
                Không phát hiện điểm nào cần lưu ý. Bạn có thể yên tâm tiếp tục.
              </p>
            ) : (
              <div className="space-y-3">
                {review_.findings.map((f) => (
                  <FindingCard key={f.id} finding={f} evidence={bundle!.evidence} />
                ))}
              </div>
            )}

            <p className="text-xs text-muted-foreground">
                Đây là cảnh báo dựa trên tri thức đã được ghi nhận, không phải bảo đảm
                tuyệt đối. Quyết định cuối cùng vẫn thuộc về bạn.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
