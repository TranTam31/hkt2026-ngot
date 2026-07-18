import { z } from "zod";

// File này cố ý chỉ phụ thuộc Zod để có thể import an toàn từ Client Components.

const nonEmptyText = z.string().trim().min(1);

export const FindingCategorySchema = z.enum([
  "hard_blocker",
  "dependency",
  "overlap",
  "conflict",
  "affected_work",
  "decision_constraint",
  "risk",
  "missing_context",
]);

export const FindingSeveritySchema = z.enum(["info", "warning", "critical"]);

export const FindingGroundingSchema = z.enum(["evidence", "inference"]);

export const PlanPersonRelationSchema = z.enum([
  "owner",
  "collaborator",
  "affected",
  "approver",
  "dependency_owner",
  "mentioned",
]);

export const PlanPersonSchema = z
  .object({
    user_id: z.string().nullable(),
    raw_name: nonEmptyText.max(200),
    relation: PlanPersonRelationSchema,
    resolved: z.boolean(),
  })
  .strict();

export const PlanProfileSchema = z
  .object({
    objective: nonEmptyText.max(2_000),
    planned_actions: z.array(nonEmptyText.max(1_000)).max(24),
    deliverables: z.array(nonEmptyText.max(1_000)).max(16),
    affected_areas: z.array(nonEmptyText.max(300)).max(16),
    dependencies: z.array(nonEmptyText.max(1_000)).max(16),
    assumptions: z.array(nonEmptyText.max(1_000)).max(16),
    // ISO-8601 khi text có ngày rõ ràng; null nếu người dùng không nêu.
    target_date: z.string().trim().min(1).max(100).nullable(),
    people: z.array(PlanPersonSchema).max(32),
  })
  .strict();

export const RosterMemberSchema = z
  .object({
    id: z.string().min(1),
    name: nonEmptyText.max(200),
    aliases: z.array(nonEmptyText.max(200)).max(32).default([]),
    team_id: z.string().nullable().default(null),
    team_name: z.string().nullable().default(null),
    active: z.boolean().default(true),
  })
  .strict();

export const CurrentActorSchema = z
  .object({
    id: z.string().min(1),
    name: nonEmptyText.max(200),
    role: z.string().nullable().default(null),
    team_id: z.string().nullable().default(null),
    team_name: z.string().nullable().default(null),
  })
  .strict();

export const EvidenceAuthorSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    active: z.boolean(),
  })
  .strict();

export const EvidenceTeamSchema = z
  .object({
    id: z.string(),
    name: z.string(),
  })
  .strict();

export const EvidencePersonSchema = z
  .object({
    user_id: z.string().nullable(),
    name: z.string().nullable(),
    active: z.boolean().nullable(),
    raw_name: z.string(),
    relation: z.string(),
    resolved: z.boolean(),
    external: z.boolean(),
  })
  .strict();

export const EvidenceLinkSchema = z
  .object({
    direction: z.enum(["outgoing", "incoming"]),
    relation: nonEmptyText,
    item_id: z.string().min(1),
    item_type: nonEmptyText,
    item_title: nonEmptyText,
  })
  .strict();

export const RetrievalReasonSchema = z.enum([
  "semantic",
  "raw_context",
  "open_blocker",
  "open_work",
  "current_decision",
  "current_risk",
  "recent_status",
  "past_outcome",
  "reusable_lesson",
  "current_rule",
]);

export const EvidenceOriginSchema = z.enum(["knowledge", "raw_context"]);
export const EvidenceTrustSchema = z.enum(["verified", "unverified"]);

export const EvidenceRefSchema = z
  .object({
    id: z.string().min(1),
    origin: EvidenceOriginSchema,
    trust: EvidenceTrustSchema,
    type: nonEmptyText,
    title: nonEmptyText,
    body: z.string(),
    source_text: z.string(),
    source_link: z.string().nullable(),
    attributes: z.record(z.string(), z.unknown()),
    created_at: z.string(),
    author: EvidenceAuthorSchema.nullable(),
    team: EvidenceTeamSchema.nullable(),
    people: z.array(EvidencePersonSchema),
    links: z.array(EvidenceLinkSchema),
    distance: z.number().finite().nonnegative().nullable(),
    retrieval_reasons: z.array(RetrievalReasonSchema).min(1),
  })
  .strict();

export const ImpactFindingSchema = z
  .object({
    id: z.string().min(1),
    category: FindingCategorySchema,
    severity: FindingSeveritySchema,
    grounding: FindingGroundingSchema,
    summary: nonEmptyText.max(1_000),
    impact: nonEmptyText.max(2_000),
    suggestion: nonEmptyText.max(2_000),
    requires_resolution: z.boolean(),
    evidence_ids: z.array(z.string()).max(16),
    affected_people: z.array(nonEmptyText.max(200)).max(16),
    affected_areas: z.array(nonEmptyText.max(300)).max(16),
  })
  .strict();

export const ReviewOutcomeSchema = z.enum([
  "no_known_conflict",
  "needs_confirmation",
  "needs_resolution",
]);

export const PlanReviewSchema = z
  .object({
    review_id: z.string().min(1),
    proposal_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    plan: PlanProfileSchema,
    findings: z.array(ImpactFindingSchema).max(24),
    evidence_ids: z.array(z.string()).max(64),
    // Server-derived taint bit, signed in the review token. If true, the model
    // saw unverified/private context and its prose cannot be published to org.
    unverified_context_used: z.boolean().default(false),
    outcome: ReviewOutcomeSchema,
    summary: nonEmptyText.max(4_000),
    reviewed_at: z.string().min(1),
  })
  .strict();

export const ResolutionDispositionSchema = z.enum([
  "resolved",
  "mitigated",
  "not_applicable",
]);

export const ResolutionSchema = z
  .object({
    finding_id: z.string().min(1),
    disposition: ResolutionDispositionSchema,
    note: nonEmptyText.max(2_000),
  })
  .strict();

export const ReviewBundleSchema = z
  .object({
    review: PlanReviewSchema,
    evidence: z.array(EvidenceRefSchema),
  })
  .strict();

export type FindingCategory = z.infer<typeof FindingCategorySchema>;
export type FindingSeverity = z.infer<typeof FindingSeveritySchema>;
export type FindingGrounding = z.infer<typeof FindingGroundingSchema>;
export type PlanPersonRelation = z.infer<typeof PlanPersonRelationSchema>;
export type PlanPerson = z.infer<typeof PlanPersonSchema>;
export type PlanProfile = z.infer<typeof PlanProfileSchema>;
export type RosterMember = z.infer<typeof RosterMemberSchema>;
export type CurrentActor = z.infer<typeof CurrentActorSchema>;
export type EvidenceAuthor = z.infer<typeof EvidenceAuthorSchema>;
export type EvidenceTeam = z.infer<typeof EvidenceTeamSchema>;
export type EvidencePerson = z.infer<typeof EvidencePersonSchema>;
export type EvidenceLink = z.infer<typeof EvidenceLinkSchema>;
export type RetrievalReason = z.infer<typeof RetrievalReasonSchema>;
export type EvidenceOrigin = z.infer<typeof EvidenceOriginSchema>;
export type EvidenceTrust = z.infer<typeof EvidenceTrustSchema>;
export type EvidenceRef = z.infer<typeof EvidenceRefSchema>;
export type ImpactFinding = z.infer<typeof ImpactFindingSchema>;
export type ReviewOutcome = z.infer<typeof ReviewOutcomeSchema>;
export type PlanReview = z.infer<typeof PlanReviewSchema>;
export type ResolutionDisposition = z.infer<typeof ResolutionDispositionSchema>;
export type Resolution = z.infer<typeof ResolutionSchema>;
export type ReviewBundle = z.infer<typeof ReviewBundleSchema>;
