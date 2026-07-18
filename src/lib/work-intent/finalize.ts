import { createHash } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { itemLinks, knowledgeItem } from "@/lib/db/schema";
import {
  analyze,
  commit,
  type CommitItem,
  type CommittedResult,
} from "@/lib/extraction/pipeline";
import type { ExtractedItem, ExtractedPerson } from "@/lib/extraction/schema";
import { embed } from "@/lib/gemini/embed";
import {
  CurrentActorSchema,
  PlanReviewSchema,
  ResolutionSchema,
  type CurrentActor,
  type PlanReview,
  type Resolution,
} from "./contracts";
import { evaluateConfirmationGate } from "./gate";
import { buildPlanSearchText } from "./retrieve-context";
import { hashProposal } from "./token";

export class EmptyFinalCommitmentError extends Error {
  constructor() {
    super(
      "Phần chốt chưa chứa cam kết hoặc tri thức nghiệp vụ đủ rõ để lưu. Hãy nêu việc sẽ làm, người phụ trách và kết quả/mốc dự kiến.",
    );
    this.name = "EmptyFinalCommitmentError";
  }
}

export class UnconfirmedWorkIntentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnconfirmedWorkIntentError";
  }
}

export type FinalizeWorkIntentInput = {
  proposalText: string;
  finalText: string;
  review: PlanReview;
  resolutions: Resolution[];
  actor: CurrentActor;
};

export type FinalizeWorkIntentResult = {
  workflowId: string;
  intentId: string;
  saved: CommittedResult[];
  alreadyFinalized: boolean;
};

const FINDING_RELATION: Record<string, string> = {
  hard_blocker: "constrained_by",
  dependency: "depends_on",
  overlap: "overlaps",
  conflict: "conflicts_with",
  affected_work: "affects",
  decision_constraint: "governed_by",
  risk: "exposed_to",
  missing_context: "reviewed_against",
};

const PRIVATE_CONTEXT_EVIDENCE_PREFIX = "context:";

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function publishableFindings(review: PlanReview) {
  if (review.unverified_context_used) return [];
  return review.findings.filter(
    (finding) =>
      !finding.evidence_ids.some((id) =>
        id.startsWith(PRIVATE_CONTEXT_EVIDENCE_PREFIX),
      ),
  );
}

export function publicReviewProjection(
  review: PlanReview,
  resolutions: Resolution[],
) {
  const resolutionByFinding = new Map(
    resolutions.map((resolution) => [resolution.finding_id, resolution]),
  );
  // Information-flow boundary: after the assessment model has seen raw/private
  // context, evidence_ids cannot prove its prose is untainted. The full review
  // remains in the short-lived signed user flow; none of its finding text is
  // persisted into organizational knowledge.
  const assessmentWasTainted = review.unverified_context_used;
  // Một finding có raw-context evidence có thể chứa tên, câu trích hoặc suy luận
  // từ nguồn private. Loại toàn finding khỏi projection org thay vì cố redact
  // bằng heuristic dễ bỏ sót. Chủ nguồn vẫn thấy finding trong phiên review ký.
  const publicFindings = publishableFindings(review)
    .map((finding) => ({
      ...finding,
      resolution: resolutionByFinding.get(finding.id) ?? null,
    }));
  const publicEvidenceIds = [
    ...new Set(
      publicFindings.flatMap((finding) =>
        finding.evidence_ids.filter(
          (id) => !id.startsWith(PRIVATE_CONTEXT_EVIDENCE_PREFIX),
        ),
      ),
    ),
  ];
  const outcome = publicFindings.some((finding) => finding.requires_resolution)
    ? "needs_resolution"
    : publicFindings.length > 0
      ? "needs_confirmation"
      : "no_known_conflict";
  const redactedCount = review.findings.length - publicFindings.length;
  const summary =
    publicFindings.length > 0
      ? `Đã đối chiếu với tri thức tổ chức và ghi nhận ${publicFindings.length} tác động có thể công bố.`
      : assessmentWasTainted || redactedCount > 0
        ? "Đã đối chiếu với tri thức tổ chức; không công bố chi tiết từ nguồn ngữ cảnh riêng tư."
        : "Đã đối chiếu với tri thức tổ chức; chưa phát hiện tác động cần ghi nhận.";
  return {
    outcome,
    summary,
    findings: publicFindings,
    evidenceIds: publicEvidenceIds,
    privateContextConsidered: assessmentWasTainted || redactedCount > 0,
    redactedCount,
  };
}

function actorAndPlanPeople(
  review: PlanReview,
  actor: CurrentActor,
): ExtractedPerson[] {
  const people: ExtractedPerson[] = [
    {
      user_id: actor.id,
      raw_name: actor.name,
      relation: "owner",
      resolved: true,
    },
  ];
  const seen = new Set([`owner:${actor.name.toLocaleLowerCase("vi")}`]);

  for (const person of review.plan.people) {
    const rawName = person.user_id === actor.id ? actor.name : person.raw_name;
    const relation = person.relation === "owner" ? "owner" : "mentioned";
    const key = `${relation}:${rawName.toLocaleLowerCase("vi")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({
      user_id: person.user_id,
      raw_name: rawName,
      relation,
      resolved: person.resolved,
    });
  }
  return people;
}

function intentItem(
  proposalText: string,
  finalText: string,
  review: PlanReview,
  resolutions: Resolution[],
  actor: CurrentActor,
): ExtractedItem {
  const publicReview = publicReviewProjection(review, resolutions);

  return {
    type: "work_intent",
    title: `Kế hoạch đã duyệt: ${review.plan.objective}`.slice(0, 240),
    body: publicReview.summary,
    attributes: {
      schema_version: "work_intent.v1",
      workflow_id: review.review_id,
      workflow_item_index: -1,
      lifecycle: "finalizing",
      actionable: false,
      objective: review.plan.objective,
      planned_actions: review.plan.planned_actions,
      deliverables: review.plan.deliverables,
      affected_areas: review.plan.affected_areas,
      dependencies: review.plan.dependencies,
      assumptions: review.plan.assumptions,
      target_date: review.plan.target_date,
      plan_people: review.plan.people,
      impact_review: {
        outcome: publicReview.outcome,
        summary: publicReview.summary,
        reviewed_at: review.reviewed_at,
        evidence_ids: publicReview.evidenceIds,
        findings: publicReview.findings,
        private_context_considered: publicReview.privateContextConsidered,
        private_context_findings_redacted: publicReview.redactedCount,
      },
      final_text: finalText,
      final_text_sha256: sha256(finalText),
    },
    people: actorAndPlanPeople(review, actor),
    // Proposal gốc là bằng chứng bất biến của item work_intent.
    source_span: proposalText,
  };
}

function enrichFinalItem(
  item: ExtractedItem,
  finalText: string,
  review: PlanReview,
  intentId: string,
  actor: CurrentActor,
  workflowItemIndex: number,
): ExtractedItem {
  const publicReview = publicReviewProjection(review, []);
  const people = [...item.people];
  if (
    ["action_item", "commitment"].includes(item.type) &&
    !people.some((person) => person.relation === "owner")
  ) {
    people.push({
      user_id: actor.id,
      raw_name: actor.name,
      relation: "owner",
      resolved: true,
    });
  }

  return {
    ...item,
    attributes: {
      ...item.attributes,
      schema_version: "confirmed_work.v1",
      workflow_id: review.review_id,
      workflow_item_index: workflowItemIndex,
      work_intent_id: intentId,
      commitment_state: "confirmed",
      review_outcome: publicReview.outcome,
      reviewed_at: review.reviewed_at,
      impact_finding_ids: publicReview.findings.map((finding) => finding.id),
      // Giữ đúng excerpt mà extraction đã neo vào phần chốt.
      source_excerpt: item.source_span,
    },
    people,
    source_span: item.source_span,
  };
}

async function findExistingIntent(workflowId: string, actorId: string) {
  const [row] = await db
    .select({
      id: knowledgeItem.id,
      attributes: knowledgeItem.attributes,
      visibility: knowledgeItem.visibility,
    })
    .from(knowledgeItem)
    .where(
      and(
        eq(knowledgeItem.type, "work_intent"),
        eq(knowledgeItem.authoredBy, actorId),
        eq(knowledgeItem.isCurrent, true),
        sql`${knowledgeItem.attributes}->>'workflow_id' = ${workflowId}`,
      ),
    )
    .limit(1);
  return row ?? null;
}

async function getWorkflowItems(
  workflowId: string,
  intentId: string,
): Promise<CommittedResult[]> {
  const rows = await db
    .select({
      id: knowledgeItem.id,
      type: knowledgeItem.type,
      title: knowledgeItem.title,
      revision: knowledgeItem.revision,
      attributes: knowledgeItem.attributes,
    })
    .from(knowledgeItem)
    .where(
      and(
        ne(knowledgeItem.id, intentId),
        eq(knowledgeItem.isCurrent, true),
        sql`${knowledgeItem.attributes}->>'workflow_id' = ${workflowId}`,
      ),
    );
  return rows.map((row) => {
    const versioned = row.attributes.version_reason === "update";
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      verdict: versioned ? "supersedes" : "new",
      action: versioned ? "versioned" : "created",
      revision: row.revision,
      linkedTo: intentId,
      supersededId: null,
    };
  });
}

async function recoverConcurrentCommit(
  workflowId: string,
  intentId: string,
  prepared: CommitItem[],
): Promise<CommittedResult[] | null> {
  const materialized = await getWorkflowItems(workflowId, intentId);
  const expectedMaterialized = prepared.filter(
    (item) => item.verdict !== "duplicate",
  ).length;
  if (materialized.length !== expectedMaterialized) return null;

  const duplicateInputs = prepared.filter(
    (item): item is CommitItem & { targetId: string } =>
      item.verdict === "duplicate" && Boolean(item.targetId),
  );
  if (duplicateInputs.length === 0) return materialized;

  const targetIds = [...new Set(duplicateInputs.map((item) => item.targetId))];
  const rows = await db
    .select({
      id: knowledgeItem.id,
      type: knowledgeItem.type,
      title: knowledgeItem.title,
      revision: knowledgeItem.revision,
    })
    .from(knowledgeItem)
    .where(
      and(
        inArray(knowledgeItem.id, targetIds),
        eq(knowledgeItem.visibility, "org"),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const reused: CommittedResult[] = [];
  for (const input of duplicateInputs) {
    const row = byId.get(input.targetId);
    if (!row) return null;
    reused.push({
      id: row.id,
      type: row.type,
      title: row.title,
      verdict: "duplicate",
      action: "reused",
      revision: Number(row.revision),
      linkedTo: row.id,
      supersededId: null,
    });
  }
  return [...materialized, ...reused];
}

async function validEvidenceIds(ids: string[]): Promise<Set<string>> {
  // Raw-context IDs dùng prefix `context:` và không thuộc knowledge_item UUID.
  // Chúng đã bị loại khỏi projection org; lọc tiếp ở boundary để không đưa
  // chuỗi không hợp lệ vào phép so sánh UUID của PostgreSQL.
  const knowledgeIds = ids.filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      id,
    ),
  );
  if (knowledgeIds.length === 0) return new Set();
  const rows = await db
    .select({ id: knowledgeItem.id })
    .from(knowledgeItem)
    .where(
      and(
        inArray(knowledgeItem.id, knowledgeIds),
        eq(knowledgeItem.visibility, "org"),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

async function linkWorkflow(
  intentId: string,
  saved: CommittedResult[],
  review: PlanReview,
) {
  // Dùng cùng information-flow boundary với projection lưu trên intent. Nếu
  // assessment từng thấy raw/private context, không persist cả relation suy ra
  // từ prose đó dù đầu kia tình cờ là một knowledge_item org.
  const findings = publishableFindings(review);
  const validEvidence = await validEvidenceIds(
    findings.flatMap((finding) => finding.evidence_ids),
  );
  const edges = new Map<string, { fromId: string; toId: string; relation: string }>();
  const add = (fromId: string, toId: string, relation: string) => {
    if (fromId === toId) return;
    edges.set(`${fromId}:${toId}:${relation}`, { fromId, toId, relation });
  };

  for (const item of saved) {
    if (item.action === "reused") {
      add(intentId, item.id, "confirms_existing");
    } else {
      add(intentId, item.id, "finalized_as");
      add(item.id, intentId, "derived_from");
    }
  }

  for (const finding of findings) {
    const relation = FINDING_RELATION[finding.category] ?? "reviewed_against";
    for (const evidenceId of finding.evidence_ids) {
      if (!validEvidence.has(evidenceId)) continue;
      add(intentId, evidenceId, relation);
      for (const item of saved) {
        if (item.action !== "reused") add(item.id, evidenceId, relation);
      }
    }
  }

  const values = [...edges.values()];
  if (values.length > 0) {
    await db.insert(itemLinks).values(values).onConflictDoNothing();
  }
}

/**
 * Chốt workflow đã qua signed confirmation gate. Proposal chỉ trở thành tri thức
 * org ở cuối; retry an toàn nhờ workflow_id + reconcile duplicate của pipeline.
 */
export async function finalizeWorkIntent(
  input: FinalizeWorkIntentInput,
): Promise<FinalizeWorkIntentResult> {
  const proposalText = input.proposalText.trim();
  const finalText = input.finalText.trim();
  const review = PlanReviewSchema.parse(input.review);
  const resolutions = z.array(ResolutionSchema).max(24).parse(input.resolutions);
  const actor = CurrentActorSchema.parse(input.actor);
  if (review.proposal_sha256 !== hashProposal(proposalText)) {
    throw new UnconfirmedWorkIntentError(
      "Kế hoạch đã thay đổi sau bước review. Vui lòng kiểm tra lại trước khi chốt.",
    );
  }
  if (finalText !== proposalText) {
    throw new UnconfirmedWorkIntentError(
      "Nội dung chốt khác bản đã review. Hãy kiểm tra lại kế hoạch trước khi lưu.",
    );
  }
  const gate = evaluateConfirmationGate(review, resolutions);
  if (!gate.ready) {
    throw new UnconfirmedWorkIntentError(
      `Kế hoạch chưa xử lý đủ blocker bắt buộc: ${gate.missing
        .map((item) => item.message)
        .join(" ")}`,
    );
  }
  const workflowId = review.review_id;

  const existing = await findExistingIntent(workflowId, actor.id);
  if (existing?.attributes.lifecycle === "finalized") {
    return {
      workflowId,
      intentId: existing.id,
      saved: await getWorkflowItems(workflowId, existing.id),
      alreadyFinalized: true,
    };
  }

  // Toàn bộ LLM/embedding work chạy trước lần ghi mới đầu tiên.
  // Phần chốt publish org, nên private context không được làm target canonical.
  const reconciled = await analyze(finalText, null);
  if (reconciled.length === 0) throw new EmptyFinalCommitmentError();

  let intentId = existing?.id ?? null;
  if (!intentId) {
    const item = intentItem(
      proposalText,
      finalText,
      review,
      resolutions,
      actor,
    );
    const embedding = await embed(
      `${buildPlanSearchText(review.plan)}\nĐề xuất gốc: ${proposalText}`,
    );
    const [created] = await commit(
      [{ item, embedding, verdict: "new", targetId: null }],
      {
        authoredBy: actor.id,
        teamId: actor.team_id,
        // Không cho draft/finalizing lọt vào org RAG nếu bước sau gặp lỗi.
        visibility: "private",
        rawSourceText: proposalText,
      },
    );
    intentId = created.id;
  }

  const prepared = reconciled.map((entry, index) => ({
    item: enrichFinalItem(
      entry.item,
      finalText,
      review,
      intentId as string,
      actor,
      index,
    ),
    embedding: entry.embedding,
    verdict: entry.verdict,
    targetId: entry.targetId,
  }));
  let saved: CommittedResult[];
  try {
    saved = await commit(prepared, {
      authoredBy: actor.id,
      teamId: actor.team_id,
      visibility: "org",
      rawSourceText: finalText,
    });
  } catch (error) {
    // Unique workflow index biến hai finalize đồng thời thành một winner. Request
    // còn lại tự đọc kết quả đã materialize và hoàn tất link/audit, không bắt user
    // nhập lại hay tạo bản sao.
    const recovered = await recoverConcurrentCommit(
      workflowId,
      intentId,
      prepared,
    );
    if (!recovered) throw error;
    saved = recovered;
  }

  await linkWorkflow(intentId, saved, review);
  await db
    .update(knowledgeItem)
    .set({
      visibility: "org",
      attributes: sql`${knowledgeItem.attributes} || jsonb_build_object(
        'lifecycle', 'finalized',
        'finalized_at', ${new Date().toISOString()}::text,
        'final_item_ids', ${JSON.stringify(saved.map((item) => item.id))}::jsonb
      )`,
    })
    .where(eq(knowledgeItem.id, intentId));

  return {
    workflowId,
    intentId,
    saved,
    alreadyFinalized: false,
  };
}
