import assert from "node:assert/strict";
import test from "node:test";
import type {
  ImpactFinding,
  PlanReview,
  Resolution,
} from "../../src/lib/work-intent/contracts";
import { evaluateConfirmationGate } from "../../src/lib/work-intent/gate";

function finding(overrides: Partial<ImpactFinding> = {}): ImpactFinding {
  return {
    id: "finding-1",
    category: "risk",
    severity: "warning",
    grounding: "evidence",
    summary: "Kế hoạch có một rủi ro cần xác nhận",
    impact: "Rủi ro có thể làm chậm tiến độ.",
    suggestion: "Xác nhận phương án giảm thiểu trước khi chốt.",
    requires_resolution: true,
    evidence_ids: [],
    affected_people: [],
    affected_areas: [],
    ...overrides,
  };
}

function review(findings: ImpactFinding[] = []): PlanReview {
  return {
    review_id: "review-1",
    proposal_sha256: "a".repeat(64),
    plan: {
      objective: "Triển khai landing page cho sự kiện",
      planned_actions: ["Hoàn thiện nội dung landing page"],
      deliverables: ["Landing page"],
      affected_areas: ["Communications"],
      dependencies: [],
      assumptions: [],
      target_date: null,
      people: [],
    },
    findings,
    evidence_ids: [],
    unverified_context_used: false,
    outcome: findings.length > 0 ? "needs_confirmation" : "no_known_conflict",
    summary: "Bản review kế hoạch.",
    reviewed_at: "2026-07-18T00:00:00.000Z",
  };
}

function resolution(
  findingId: string,
  disposition: Resolution["disposition"] = "resolved",
): Resolution {
  return {
    finding_id: findingId,
    disposition,
    note: "Đã kiểm tra và xử lý với người phụ trách.",
  };
}

test("ready khi review không có finding cần xử lý", () => {
  assert.deepEqual(evaluateConfirmationGate(review(), []), {
    ready: true,
    missing: [],
  });
});

test("không ready khi thiếu resolution bắt buộc", () => {
  const result = evaluateConfirmationGate(
    review([finding({ category: "hard_blocker" })]),
    [],
  );

  assert.equal(result.ready, false);
  assert.deepEqual(
    result.missing.map((item) => [item.finding_id, item.reason]),
    [["finding-1", "missing_resolution"]],
  );
});

test("ghi chú rỗng bị coi là resolution không hợp lệ", () => {
  const result = evaluateConfirmationGate(
    review([finding({ category: "hard_blocker" })]),
    [
    {
      finding_id: "finding-1",
      disposition: "resolved",
      note: "   ",
    },
    ],
  );

  assert.equal(result.ready, false);
  assert.ok(
    result.missing.some(
      (item) =>
        item.finding_id === "finding-1" &&
        item.reason === "invalid_resolution",
    ),
  );
  assert.ok(
    result.missing.some(
      (item) =>
        item.finding_id === "finding-1" &&
        item.reason === "missing_resolution",
    ),
  );
});

test("risk tư vấn không bắt người dùng nhập resolution", () => {
  const result = evaluateConfirmationGate(review([finding()]), []);

  assert.deepEqual(result, { ready: true, missing: [] });
});

test("critical hard_blocker chỉ qua gate khi disposition là resolved", async (t) => {
  const hardBlocker = finding({
    category: "hard_blocker",
    severity: "critical",
  });

  for (const disposition of ["mitigated", "not_applicable"] as const) {
    await t.test(`không chấp nhận ${disposition}`, () => {
      const result = evaluateConfirmationGate(review([hardBlocker]), [
        resolution("finding-1", disposition),
      ]);

      assert.equal(result.ready, false);
      assert.ok(
        result.missing.some(
          (item) =>
            item.finding_id === "finding-1" &&
            item.reason === "critical_hard_blocker_must_be_resolved",
        ),
      );
    });
  }

  await t.test("chấp nhận resolved", () => {
    assert.deepEqual(
      evaluateConfirmationGate(review([hardBlocker]), [
        resolution("finding-1", "resolved"),
      ]),
      { ready: true, missing: [] },
    );
  });
});

test("phát hiện resolution tham chiếu finding lạ và resolution trùng ID", () => {
  const result = evaluateConfirmationGate(
    review([finding({ category: "hard_blocker" })]),
    [
    resolution("finding-khong-ton-tai"),
    resolution("finding-1"),
    {
      ...resolution("finding-1"),
      note: "Một câu trả lời thứ hai cho cùng finding.",
    },
    ],
  );

  assert.equal(result.ready, false);
  assert.deepEqual(
    new Set(result.missing.map((item) => item.reason)),
    new Set(["unknown_finding", "duplicate_resolution"]),
  );
});
