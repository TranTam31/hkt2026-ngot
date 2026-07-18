import assert from "node:assert/strict";
import test from "node:test";
import type {
  CurrentActor,
  EvidenceRef,
  ImpactFinding,
  PlanProfile,
} from "../../src/lib/work-intent/contracts";

// review.ts ghép policy thuần với adapter DB/Gemini. Unit test không gọi adapter,
// nhưng module của chúng validate cấu hình ngay lúc import.
process.env.GEMINI_API_KEY ??= "work-intent-unit-test-key";
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/test";

type FindingDraft = Omit<ImpactFinding, "id">;

async function applyPolicy(drafts: FindingDraft[], evidenceRows: EvidenceRef[]) {
  const { sanitizeFindings } = await import("../../src/lib/work-intent/review");
  return sanitizeFindings(drafts, evidenceRows, PLAN, ACTOR);
}

const ACTOR: CurrentActor = {
  id: "user-1",
  name: "Lan",
  role: "Lead",
  team_id: "team-1",
  team_name: "Operations",
};

const PLAN: PlanProfile = {
  objective: "Ra mắt landing page",
  planned_actions: ["Đưa landing page lên production"],
  deliverables: ["Landing page"],
  affected_areas: ["Website"],
  dependencies: [],
  assumptions: [],
  target_date: null,
  people: [],
};

// Bản rút gọn: EvidenceRef không còn origin/trust (chỉ 1 lane knowledge).
function evidence(
  id: string,
  type: string,
  attributes: Record<string, unknown> = {},
): EvidenceRef {
  return {
    id,
    type,
    title: `Nguồn ${id}`,
    body: "Thông tin nghiệp vụ đã ghi nhận.",
    source_text: "Thông tin nghiệp vụ đã ghi nhận.",
    source_link: null,
    attributes,
    created_at: "2026-07-18T00:00:00.000Z",
    author: null,
    team: null,
    people: [],
    links: [],
    distance: 0.1,
    retrieval_reasons: ["semantic"],
  };
}

function draft(overrides: Partial<FindingDraft> = {}): FindingDraft {
  return {
    category: "risk",
    severity: "warning",
    grounding: "evidence",
    summary: "Có thể chậm tiến độ",
    impact: "Kế hoạch vẫn làm được nhưng có thể chậm.",
    suggestion: "Theo dõi và cập nhật mốc bàn giao.",
    requires_resolution: true,
    evidence_ids: ["risk-1"],
    affected_people: [],
    affected_areas: ["Website"],
    ...overrides,
  };
}

test("risk/dependency chỉ là tư vấn dù model yêu cầu resolution", async () => {
  const findings = await applyPolicy([draft()], [evidence("risk-1", "risk")]);

  assert.equal(findings.length, 1);
  assert.equal(findings[0].category, "risk");
  assert.equal(findings[0].requires_resolution, false);
});

test("chỉ blocker đang mở có nguồn mới chặn bước finalize", async () => {
  const findings = await applyPolicy(
    [
      draft({
        category: "hard_blocker",
        severity: "critical",
        summary: "Landing page đang bị chặn",
        evidence_ids: ["blocker-1"],
      }),
    ],
    [evidence("blocker-1", "blocker", { resolved: false })],
  );

  assert.equal(findings.length, 1);
  assert.equal(findings[0].category, "hard_blocker");
  assert.equal(findings[0].grounding, "evidence");
  assert.equal(findings[0].requires_resolution, true);
});

test("blocker đã gỡ bị hạ thành risk và không bắt xác nhận", async () => {
  const findings = await applyPolicy(
    [draft({ category: "hard_blocker", severity: "critical", evidence_ids: ["blocker-closed"] })],
    [evidence("blocker-closed", "blocker", { resolved: true })],
  );

  assert.equal(findings.length, 1);
  assert.equal(findings[0].category, "risk");
  assert.equal(findings[0].severity, "warning");
  assert.equal(findings[0].grounding, "inference");
  assert.equal(findings[0].requires_resolution, false);
});

test("nguồn không phải blocker không thể tự tạo hard_blocker", async () => {
  const findings = await applyPolicy(
    [draft({ category: "hard_blocker", severity: "critical", evidence_ids: ["note-1"] })],
    [evidence("note-1", "status")],
  );

  assert.equal(findings.length, 1);
  assert.equal(findings[0].category, "risk");
  assert.equal(findings[0].severity, "warning");
  assert.equal(findings[0].grounding, "inference");
  assert.equal(findings[0].requires_resolution, false);
});

test("nguồn không phải decision không thể tự tạo decision_constraint", async () => {
  const findings = await applyPolicy(
    [draft({ category: "decision_constraint", severity: "critical", evidence_ids: ["note-2"] })],
    [evidence("note-2", "status")],
  );

  assert.equal(findings.length, 1);
  assert.equal(findings[0].category, "risk");
  assert.equal(findings[0].severity, "warning");
  assert.equal(findings[0].grounding, "inference");
});

test("finding bịa evidence_ids bị loại (không còn grounding)", async () => {
  const findings = await applyPolicy(
    [draft({ evidence_ids: ["khong-ton-tai"] })],
    [evidence("risk-1", "risk")],
  );

  assert.equal(findings.length, 0);
});
