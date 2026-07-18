import assert from "node:assert/strict";
import test from "node:test";
import type {
  ImpactFinding,
  PlanReview,
  Resolution,
} from "../../src/lib/work-intent/contracts";
import {
  WorkIntentTokenError,
  createConfirmationToken,
  createReviewToken,
  hashProposal,
  verifyConfirmationToken,
  verifyReviewToken,
} from "../../src/lib/work-intent/token";

const SECRET = "work-intent-test-secret-with-at-least-32-bytes";
const USER_ID = "user-1";
const PROPOSAL = "Tôi sẽ hoàn thiện landing page và bàn giao vào thứ Sáu.";
const NOW = new Date("2026-07-18T00:00:00.000Z");

function finding(): ImpactFinding {
  return {
    id: "finding-1",
    category: "hard_blocker",
    severity: "warning",
    grounding: "evidence",
    summary: "Chưa thể bàn giao vì lịch chưa được owner xác nhận",
    impact: "Không thể bàn giao trước khi owner xác nhận lịch.",
    suggestion: "Thống nhất lịch với owner hiện tại trước khi chốt.",
    requires_resolution: true,
    evidence_ids: ["evidence-1"],
    affected_people: ["Lan"],
    affected_areas: ["Communications"],
  };
}

function review(): PlanReview {
  return {
    review_id: "review-1",
    proposal_sha256: hashProposal(PROPOSAL),
    plan: {
      objective: "Hoàn thiện landing page",
      planned_actions: ["Viết nội dung", "Bàn giao landing page"],
      deliverables: ["Landing page"],
      affected_areas: ["Communications"],
      dependencies: [],
      assumptions: [],
      target_date: "2026-07-24",
      people: [],
    },
    findings: [finding()],
    evidence_ids: ["evidence-1"],
    unverified_context_used: false,
    outcome: "needs_confirmation",
    summary: "Có một cảnh báo cần xử lý trước khi chốt.",
    reviewed_at: NOW.toISOString(),
  };
}

function resolutions(): Resolution[] {
  return [
    {
      finding_id: "finding-1",
      disposition: "resolved",
      note: "Đã thống nhất lịch bàn giao với Lan.",
    },
  ];
}

function expectTokenError(
  action: () => unknown,
  expectedCode: WorkIntentTokenError["code"],
) {
  assert.throws(action, (error: unknown) => {
    assert.ok(error instanceof WorkIntentTokenError);
    assert.equal(error.code, expectedCode);
    return true;
  });
}

function tamper(token: string): string {
  const last = token.at(-1);
  assert.ok(last);
  return token.slice(0, -1) + (last === "a" ? "b" : "a");
}

test("review token và confirmation token roundtrip với claims đã ràng buộc", () => {
  const planReview = review();
  const reviewToken = createReviewToken({
    userId: USER_ID,
    proposalText: PROPOSAL,
    review: planReview,
    secret: SECRET,
    ttlSeconds: 120,
    now: NOW,
  });

  const reviewClaims = verifyReviewToken({
    token: reviewToken,
    userId: USER_ID,
    proposalText: PROPOSAL,
    secret: SECRET,
    now: NOW,
  });
  assert.equal(reviewClaims.kind, "work_intent_review");
  assert.equal(reviewClaims.sub, USER_ID);
  assert.equal(reviewClaims.proposal_sha256, hashProposal(PROPOSAL));

  const confirmationToken = createConfirmationToken({
    reviewToken,
    userId: USER_ID,
    proposalText: PROPOSAL,
    resolutions: resolutions(),
    secret: SECRET,
    ttlSeconds: 60,
    now: NOW,
  });
  const confirmationClaims = verifyConfirmationToken({
    confirmationToken,
    userId: USER_ID,
    proposalText: PROPOSAL,
    secret: SECRET,
    now: NOW,
  });

  assert.equal(confirmationClaims.kind, "work_intent_confirmation");
  assert.equal(confirmationClaims.sub, USER_ID);
  assert.deepEqual(confirmationClaims.review, planReview);
  assert.deepEqual(confirmationClaims.resolutions, resolutions());
  assert.ok(confirmationClaims.exp <= reviewClaims.exp);
});

test("review token từ chối user không khớp", () => {
  const planReview = review();
  const token = createReviewToken({
    userId: USER_ID,
    proposalText: PROPOSAL,
    review: planReview,
    secret: SECRET,
    now: NOW,
  });

  expectTokenError(
    () =>
      verifyReviewToken({
        token,
        userId: "user-2",
        proposalText: PROPOSAL,
        review: planReview,
        secret: SECRET,
        now: NOW,
      }),
    "mismatch",
  );
});

test("review token từ chối proposal đã bị thay đổi", () => {
  const planReview = review();
  const token = createReviewToken({
    userId: USER_ID,
    proposalText: PROPOSAL,
    review: planReview,
    secret: SECRET,
    now: NOW,
  });

  expectTokenError(
    () =>
      verifyReviewToken({
        token,
        userId: USER_ID,
        proposalText: `${PROPOSAL} Nội dung bị sửa.`,
        review: planReview,
        secret: SECRET,
        now: NOW,
      }),
    "mismatch",
  );
});

test("token bị sửa chữ ký bị từ chối", () => {
  const planReview = review();
  const token = createReviewToken({
    userId: USER_ID,
    proposalText: PROPOSAL,
    review: planReview,
    secret: SECRET,
    now: NOW,
  });

  expectTokenError(
    () =>
      verifyReviewToken({
        token: tamper(token),
        userId: USER_ID,
        proposalText: PROPOSAL,
        review: planReview,
        secret: SECRET,
        now: NOW,
      }),
    "invalid",
  );
});

test("review token hết hạn bị từ chối tại đúng mốc exp", () => {
  const planReview = review();
  const token = createReviewToken({
    userId: USER_ID,
    proposalText: PROPOSAL,
    review: planReview,
    secret: SECRET,
    ttlSeconds: 60,
    now: NOW,
  });

  expectTokenError(
    () =>
      verifyReviewToken({
        token,
        userId: USER_ID,
        proposalText: PROPOSAL,
        review: planReview,
        secret: SECRET,
        now: NOW.getTime() + 60_000,
      }),
    "expired",
  );
});

test("confirmation token cũng chống tamper", () => {
  const planReview = review();
  const reviewToken = createReviewToken({
    userId: USER_ID,
    proposalText: PROPOSAL,
    review: planReview,
    secret: SECRET,
    now: NOW,
  });
  const confirmationToken = createConfirmationToken({
    reviewToken,
    userId: USER_ID,
    proposalText: PROPOSAL,
    resolutions: resolutions(),
    secret: SECRET,
    now: NOW,
  });

  expectTokenError(
    () =>
      verifyConfirmationToken({
        confirmationToken: tamper(confirmationToken),
        userId: USER_ID,
        proposalText: PROPOSAL,
        secret: SECRET,
        now: NOW,
      }),
    "invalid",
  );
});
