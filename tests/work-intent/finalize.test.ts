import assert from "node:assert/strict";
import test from "node:test";
import type {
  CurrentActor,
  ImpactFinding,
  PlanReview,
} from "../../src/lib/work-intent/contracts";
import { hashProposal } from "../../src/lib/work-intent/token";

process.env.GEMINI_API_KEY ??= "work-intent-unit-test-key";
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/test";

const PROPOSAL = "Tôi sẽ hoàn thiện landing page và bàn giao vào thứ Sáu.";

const ACTOR: CurrentActor = {
  id: "user-1",
  name: "Lan",
  role: "Lead",
  team_id: "team-1",
  team_name: "Operations",
};

function blocker(): ImpactFinding {
  return {
    id: "finding-1",
    category: "hard_blocker",
    severity: "critical",
    grounding: "evidence",
    summary: "Landing page đang bị chặn",
    impact: "Không thể deploy cho tới khi được duyệt banner.",
    suggestion: "Hoàn tất duyệt banner trước khi chốt.",
    requires_resolution: true,
    evidence_ids: ["blocker-1"],
    affected_people: [],
    affected_areas: ["Website"],
  };
}

function review(
  findings: ImpactFinding[] = [],
  unverifiedContextUsed = false,
): PlanReview {
  return {
    review_id: "review-1",
    proposal_sha256: hashProposal(PROPOSAL),
    plan: {
      objective: "Hoàn thiện landing page",
      planned_actions: ["Bàn giao landing page"],
      deliverables: ["Landing page"],
      affected_areas: ["Website"],
      dependencies: [],
      assumptions: [],
      target_date: null,
      people: [],
    },
    findings,
    evidence_ids: findings.flatMap((finding) => finding.evidence_ids),
    unverified_context_used: unverifiedContextUsed,
    outcome: findings.length ? "needs_resolution" : "no_known_conflict",
    summary: "Bản review kế hoạch.",
    reviewed_at: "2026-07-18T00:00:00.000Z",
  };
}

test("finalize từ chối proposal không khớp bản review trước khi chạm DB", async () => {
  const { finalizeWorkIntent, UnconfirmedWorkIntentError } = await import(
    "../../src/lib/work-intent/finalize"
  );

  await assert.rejects(
    finalizeWorkIntent({
      proposalText: `${PROPOSAL} Nội dung đã bị đổi.`,
      finalText: PROPOSAL,
      review: review(),
      resolutions: [],
      actor: ACTOR,
    }),
    UnconfirmedWorkIntentError,
  );
});

test("finalize tính lại gate và từ chối blocker chưa xử lý", async () => {
  const { finalizeWorkIntent, UnconfirmedWorkIntentError } = await import(
    "../../src/lib/work-intent/finalize"
  );

  await assert.rejects(
    finalizeWorkIntent({
      proposalText: PROPOSAL,
      finalText: PROPOSAL,
      review: review([blocker()]),
      resolutions: [],
      actor: ACTOR,
    }),
    UnconfirmedWorkIntentError,
  );
});

test("finalize không cho thay nội dung sau khi proposal đã được ký", async () => {
  const { finalizeWorkIntent, UnconfirmedWorkIntentError } = await import(
    "../../src/lib/work-intent/finalize"
  );

  await assert.rejects(
    finalizeWorkIntent({
      proposalText: PROPOSAL,
      finalText: "Tôi sẽ thực hiện một kế hoạch hoàn toàn khác.",
      review: review(),
      resolutions: [],
      actor: ACTOR,
    }),
    UnconfirmedWorkIntentError,
  );
});

test("projection org loại toàn bộ finding bắt nguồn từ raw context private", async () => {
  const { publicReviewProjection } = await import(
    "../../src/lib/work-intent/finalize"
  );
  const rawFinding: ImpactFinding = {
    id: "finding-private",
    category: "risk",
    severity: "warning",
    grounding: "inference",
    summary: "Chi tiết nhạy cảm từ email riêng",
    impact: "Có thể ảnh hưởng công việc.",
    suggestion: "Xác minh riêng.",
    requires_resolution: false,
    evidence_ids: ["context:11111111-1111-4111-8111-111111111111"],
    affected_people: ["Người trong email"],
    affected_areas: ["Vận hành"],
  };
  const canonical = blocker();
  const projection = publicReviewProjection(
    review([rawFinding, canonical]),
    [
      {
        finding_id: canonical.id,
        disposition: "resolved",
        note: "Đã gỡ blocker.",
      },
    ],
  );

  assert.deepEqual(projection.evidenceIds, ["blocker-1"]);
  assert.equal(projection.findings.length, 1);
  assert.equal(projection.findings[0].id, canonical.id);
  assert.equal(projection.privateContextConsidered, true);
  assert.equal(projection.redactedCount, 1);
  assert.doesNotMatch(JSON.stringify(projection), /Chi tiết nhạy cảm|Người trong email/);
});

test("projection org loại mọi prose khi model từng thấy raw dù model không cite raw", async () => {
  const { publicReviewProjection } = await import(
    "../../src/lib/work-intent/finalize"
  );
  const taintedFinding: ImpactFinding = {
    ...blocker(),
    id: "finding-tainted",
    summary: "Bí mật suy ra từ email riêng nhưng chỉ cite nguồn org",
    evidence_ids: ["11111111-1111-4111-8111-111111111111"],
  };
  const projection = publicReviewProjection(
    review([taintedFinding], true),
    [],
  );

  assert.equal(projection.privateContextConsidered, true);
  assert.equal(projection.redactedCount, 1);
  assert.deepEqual(projection.findings, []);
  assert.deepEqual(projection.evidenceIds, []);
  assert.doesNotMatch(JSON.stringify(projection), /Bí mật suy ra/);
});
