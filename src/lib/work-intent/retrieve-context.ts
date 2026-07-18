import { inArray, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { itemPeople, users } from "@/lib/db/schema";
import { embed } from "@/lib/gemini/embed";
import {
  assertRetrievalViewerId,
  type RetrievalViewerId,
} from "@/lib/rag/access";
import { stripPrivateProvenance } from "@/lib/ingestion/promotion-policy";
import {
  EvidenceRefSchema,
  PlanProfileSchema,
  type EvidenceLink,
  type EvidencePerson,
  type EvidenceRef,
  type PlanProfile,
  type RetrievalReason,
} from "./contracts";

const COMPLETED_STATUSES = [
  "done",
  "completed",
  "complete",
  "resolved",
  "closed",
  "cancelled",
  "canceled",
  "hoan_thanh",
  "đã xong",
];

// Không ép AI đánh giá kế hoạch bằng những item chỉ "gần nhất" nhưng thực tế xa.
// 0.68 đồng bộ với ngưỡng semantic của Ask; structured buckets vẫn bảo toàn loại.
const PLAN_CONTEXT_MAX_DISTANCE = 0.68;
const RAW_CONTEXT_MAX_DISTANCE = 0.6;

type EvidenceRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  source_text: string;
  source_link: string | null;
  attributes: Record<string, unknown>;
  created_at: string | Date;
  author_id: string | null;
  author_name: string | null;
  author_active: boolean | null;
  team_id: string | null;
  team_name: string | null;
  distance: number | string | null;
  structured_reason?: RetrievalReason | null;
};

type RawContextRow = EvidenceRow & {
  raw_author: string | null;
  occurred_at: string | Date | null;
  confidence: number | string | null;
  source_locator: Record<string, unknown> | null;
  source_channel: string;
  document_id: string;
  document_version: number;
  chunk_ordinal: number;
};

type MutableEvidence = Omit<
  EvidenceRef,
  "people" | "links" | "retrieval_reasons"
> & {
  people: EvidencePerson[];
  links: EvidenceLink[];
  reasons: Set<RetrievalReason>;
};

export type RetrievePlanContextOptions = {
  viewerId: RetrievalViewerId;
  queryEmbedding?: number[];
  limit?: number;
  semanticLimit?: number;
  structuredLimit?: number;
};

export function buildPlanSearchText(planInput: PlanProfile): string {
  const plan = PlanProfileSchema.parse(planInput);
  const people = plan.people
    .map((person) => `${person.raw_name} (${person.relation})`)
    .join(", ");
  return [
    `Mục tiêu: ${plan.objective}`,
    plan.planned_actions.length
      ? `Hành động dự kiến: ${plan.planned_actions.join("; ")}`
      : "",
    plan.deliverables.length ? `Đầu ra: ${plan.deliverables.join("; ")}` : "",
    plan.affected_areas.length
      ? `Phạm vi ảnh hưởng: ${plan.affected_areas.join("; ")}`
      : "",
    plan.dependencies.length ? `Phụ thuộc: ${plan.dependencies.join("; ")}` : "",
    plan.assumptions.length ? `Giả định: ${plan.assumptions.join("; ")}` : "",
    plan.target_date ? `Mốc mục tiêu: ${plan.target_date}` : "",
    people ? `Người liên quan: ${people}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function asIso(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function rowToEvidence(
  row: EvidenceRow,
  reason: RetrievalReason,
  origin: "knowledge" | "raw_context" = "knowledge",
): MutableEvidence {
  const distance = row.distance === null ? null : Number(row.distance);
  return {
    id: row.id,
    origin,
    trust: origin === "knowledge" ? "verified" : "unverified",
    type: row.type,
    title: row.title,
    body: row.body ?? "",
    source_text: row.source_text ?? "",
    source_link: row.source_link ?? null,
    attributes:
      origin === "knowledge"
        ? stripPrivateProvenance(row.attributes ?? {})
        : (row.attributes ?? {}),
    created_at: asIso(row.created_at),
    author:
      row.author_id && row.author_name && row.author_active !== null
        ? {
            id: row.author_id,
            name: row.author_name,
            active: row.author_active,
          }
        : null,
    team:
      row.team_id && row.team_name
        ? { id: row.team_id, name: row.team_name }
        : null,
    people: [],
    links: [],
    distance: distance !== null && Number.isFinite(distance) ? distance : null,
    reasons: new Set([reason]),
  };
}

function mergeRow(
  byId: Map<string, MutableEvidence>,
  row: EvidenceRow,
  reason: RetrievalReason,
) {
  const existing = byId.get(row.id);
  if (!existing) {
    byId.set(row.id, rowToEvidence(row, reason));
    return;
  }
  existing.reasons.add(reason);
  const distance = row.distance === null ? null : Number(row.distance);
  if (
    distance !== null &&
    Number.isFinite(distance) &&
    (existing.distance === null || distance < existing.distance)
  ) {
    existing.distance = distance;
  }
}

function rawRowToEvidence(row: RawContextRow): MutableEvidence {
  const evidence = rowToEvidence(row, "raw_context", "raw_context");
  evidence.attributes = {
    ...evidence.attributes,
    source_channel: row.source_channel,
    document_id: row.document_id,
    document_version: Number(row.document_version),
    chunk_ordinal: Number(row.chunk_ordinal),
    source_locator: row.source_locator ?? {},
    raw_author: row.raw_author,
    occurred_at: row.occurred_at ? asIso(row.occurred_at) : null,
    confidence: row.confidence === null ? null : Number(row.confidence),
  };
  return evidence;
}

function selectDualLane(
  canonical: MutableEvidence[],
  raw: MutableEvidence[],
  limit: number,
): MutableEvidence[] {
  const rawCap = Math.min(6, Math.max(1, Math.floor(limit / 3)));
  const canonicalRanked = selectWithReservations(canonical, limit);
  const rawRanked = [...raw].sort(byDistanceThenDate);
  const selected = canonicalRanked.slice(0, Math.max(0, limit - rawCap));
  selected.push(...rawRanked.slice(0, Math.min(rawCap, limit - selected.length)));
  for (const item of [...canonicalRanked, ...rawRanked]) {
    if (selected.length >= limit) break;
    if (!selected.some((existing) => existing.id === item.id)) selected.push(item);
  }
  return selected;
}

function byDistanceThenDate(a: MutableEvidence, b: MutableEvidence): number {
  const ad = a.distance ?? Number.POSITIVE_INFINITY;
  const bd = b.distance ?? Number.POSITIVE_INFINITY;
  if (ad !== bd) return ad - bd;
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
}

function selectWithReservations(
  candidates: MutableEvidence[],
  limit: number,
): MutableEvidence[] {
  const selected: MutableEvidence[] = [];
  const selectedIds = new Set<string>();
  const add = (items: MutableEvidence[], cap: number) => {
    for (const item of items.sort(byDistanceThenDate)) {
      if (selected.length >= limit || cap <= 0) break;
      if (selectedIds.has(item.id)) continue;
      selected.push(item);
      selectedIds.add(item.id);
      cap--;
    }
  };
  const withReason = (reason: RetrievalReason) =>
    candidates.filter((candidate) => candidate.reasons.has(reason));

  // Giữ chỗ cho vấn đề đang mở, nhưng vẫn bảo toàn một lát cắt semantic rộng.
  add(withReason("open_blocker"), Math.min(3, limit));
  add(withReason("current_rule"), Math.min(2, Math.max(0, limit - selected.length)));
  add(withReason("current_decision"), Math.min(2, Math.max(0, limit - selected.length)));
  add(withReason("past_outcome"), Math.min(2, Math.max(0, limit - selected.length)));
  add(withReason("reusable_lesson"), Math.min(2, Math.max(0, limit - selected.length)));
  add(withReason("open_work"), Math.min(2, Math.max(0, limit - selected.length)));
  add(withReason("current_risk"), Math.min(2, Math.max(0, limit - selected.length)));
  add(withReason("recent_status"), Math.min(1, Math.max(0, limit - selected.length)));
  add(withReason("semantic"), Math.min(6, Math.max(0, limit - selected.length)));
  add(candidates, Math.max(0, limit - selected.length));
  return selected;
}

async function attachPeople(items: MutableEvidence[]) {
  if (items.length === 0) return;
  const ids = items.map((item) => item.id);
  const rows = await db
    .select({
      itemId: itemPeople.itemId,
      userId: itemPeople.userId,
      userName: users.name,
      userActive: users.active,
      rawName: itemPeople.rawName,
      relation: itemPeople.relation,
      resolved: itemPeople.resolved,
      external: itemPeople.external,
    })
    .from(itemPeople)
    .leftJoin(users, eq(itemPeople.userId, users.id))
    .where(inArray(itemPeople.itemId, ids));

  const byId = new Map(items.map((item) => [item.id, item]));
  for (const row of rows) {
    const item = byId.get(row.itemId);
    if (!item) continue;
    item.people.push({
      user_id: row.userId ?? null,
      name: row.userName ?? null,
      active: row.userId ? (row.userActive ?? null) : null,
      raw_name: row.rawName,
      relation: row.relation,
      resolved: row.resolved,
      external: row.external,
    });
  }
}

async function attachOrgOneHopLinks(items: MutableEvidence[]) {
  if (items.length === 0) return;
  const ids = items.map((item) => item.id);
  const idSql = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = await db.execute<{
    from_id: string;
    to_id: string;
    relation: string;
    from_type: string;
    from_title: string;
    to_type: string;
    to_title: string;
  }>(sql`
    select
      il.from_id,
      il.to_id,
      il.relation,
      src.type as from_type,
      src.title as from_title,
      dst.type as to_type,
      dst.title as to_title
    from item_links il
    join knowledge_item src on src.id = il.from_id
    join knowledge_item dst on dst.id = il.to_id
    where (il.from_id in (${idSql}) or il.to_id in (${idSql}))
      and src.visibility = 'org'
      and dst.visibility = 'org'
  `);

  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = new Map<string, Set<string>>();
  const add = (baseId: string, link: EvidenceLink) => {
    const item = byId.get(baseId);
    if (!item) return;
    const key = `${link.direction}:${link.relation}:${link.item_id}`;
    const keys = seen.get(baseId) ?? new Set<string>();
    if (keys.has(key) || keys.size >= 12) return;
    keys.add(key);
    seen.set(baseId, keys);
    item.links.push(link);
  };

  for (const row of rows) {
    add(row.from_id, {
      direction: "outgoing",
      relation: row.relation,
      item_id: row.to_id,
      item_type: row.to_type,
      item_title: row.to_title,
    });
    add(row.to_id, {
      direction: "incoming",
      relation: row.relation,
      item_id: row.from_id,
      item_type: row.from_type,
      item_title: row.from_title,
    });
  }
}

/**
 * Hybrid retrieval cho impact review: semantic trên toàn kho + lát cắt nghiệp vụ
 * ưu tiên việc/blocker đang mở và tri thức hiện hành. Hàm chỉ đọc DB.
 */
export async function retrievePlanContext(
  planInput: PlanProfile,
  options: RetrievePlanContextOptions,
): Promise<EvidenceRef[]> {
  assertRetrievalViewerId(options.viewerId);
  const plan = PlanProfileSchema.parse(planInput);
  const limit = Math.max(1, Math.min(options.limit ?? 18, 30));
  const semanticLimit = Math.max(1, Math.min(options.semanticLimit ?? 12, 30));
  const structuredLimit = Math.max(1, Math.min(options.structuredLimit ?? 30, 50));
  const queryEmbedding =
    options.queryEmbedding ?? (await embed(buildPlanSearchText(plan)));
  const vecLiteral = `[${queryEmbedding.join(",")}]`;
  const completed = COMPLETED_STATUSES;

  const [semanticRows, structuredRows, rawRows] = await Promise.all([
    db.execute<EvidenceRow>(sql`
      select
        ki.id, ki.type, ki.title, ki.body,
        coalesce(
          nullif(ki.source_text, ''),
          nullif(ki.attributes->>'source_excerpt', ''),
          ki.body,
          ki.title
        ) as source_text,
        case when ki.attributes ? 'source_document_id' then null else ki.source_link end as source_link,
        case
          when ki.attributes ? 'source_document_id'
            then ki.attributes
              - 'source_document_id'
              - 'source_document_version_id'
              - 'source_document_version'
              - 'source_name'
              - 'source_locator'
          else ki.attributes
        end as attributes,
        ki.created_at,
        u.id as author_id, u.name as author_name, u.active as author_active,
        t.id as team_id, t.name as team_name,
        ki.embedding <=> ${vecLiteral}::vector as distance
      from knowledge_item ki
      left join users u on u.id = ki.authored_by
      left join teams t on t.id = ki.team_id
      where ki.visibility = 'org'
        and coalesce(ki.attributes->>'publication_state', 'published') <> 'quarantined_unverified'
        and ki.is_current = true
        and ki.embedding is not null
        and (ki.embedding <=> ${vecLiteral}::vector) <= ${PLAN_CONTEXT_MAX_DISTANCE}
        and lower(coalesce(ki.attributes->>'superseded', 'false')) not in ('true', '1', 'yes')
      order by ki.embedding <=> ${vecLiteral}::vector
      limit ${semanticLimit}
    `),
    db.execute<EvidenceRow>(sql`
      with candidates as (
        select
          ki.id, ki.type, ki.title, ki.body,
          coalesce(
            nullif(ki.source_text, ''),
            nullif(ki.attributes->>'source_excerpt', ''),
            ki.body,
            ki.title
          ) as source_text,
          case when ki.attributes ? 'source_document_id' then null else ki.source_link end as source_link,
          case
            when ki.attributes ? 'source_document_id'
              then ki.attributes
                - 'source_document_id'
                - 'source_document_version_id'
                - 'source_document_version'
                - 'source_name'
                - 'source_locator'
            else ki.attributes
          end as attributes,
          ki.created_at,
          u.id as author_id, u.name as author_name, u.active as author_active,
          t.id as team_id, t.name as team_name,
          case
            when ki.embedding is null then null
            else ki.embedding <=> ${vecLiteral}::vector
          end as distance,
          case
            when ki.type = 'blocker'
              and lower(coalesce(ki.attributes->>'resolved', 'false')) not in ('true', '1', 'yes')
              then 'open_blocker'
            when ki.type in ('action_item', 'commitment')
              and lower(coalesce(ki.attributes->>'resolved', 'false')) not in ('true', '1', 'yes')
              and lower(coalesce(ki.attributes->>'status', '')) not in (${sql.join(completed.map((status) => sql`${status}`), sql`, `)})
              then 'open_work'
            when ki.type = 'decision' then 'current_decision'
            when ki.type = 'risk'
              and lower(coalesce(ki.attributes->>'resolved', 'false')) not in ('true', '1', 'yes')
              then 'current_risk'
            when ki.type = 'status' then 'recent_status'
            when ki.type = 'outcome' then 'past_outcome'
            when ki.type = 'lesson' then 'reusable_lesson'
            when ki.type in ('policy', 'procedure', 'business_rule', 'exception')
              then 'current_rule'
            else null
          end as structured_reason
        from knowledge_item ki
        left join users u on u.id = ki.authored_by
        left join teams t on t.id = ki.team_id
        where ki.visibility = 'org'
          and coalesce(ki.attributes->>'publication_state', 'published') <> 'quarantined_unverified'
          and ki.is_current = true
          and ki.embedding is not null
          and (ki.embedding <=> ${vecLiteral}::vector) <= ${PLAN_CONTEXT_MAX_DISTANCE}
          and lower(coalesce(ki.attributes->>'superseded', 'false')) not in ('true', '1', 'yes')
      ), ranked as (
        select *, row_number() over (
          partition by structured_reason
          order by distance asc nulls last, created_at desc
        ) as bucket_rank
        from candidates
        where structured_reason is not null
      )
      select
        id, type, title, body, source_text, source_link, attributes, created_at,
        author_id, author_name, author_active, team_id, team_name, distance,
        structured_reason
      from ranked
      where bucket_rank <= 6
      order by
        case structured_reason
          when 'open_blocker' then 1
          when 'open_work' then 2
          when 'current_decision' then 3
          when 'current_rule' then 4
          when 'past_outcome' then 5
          when 'reusable_lesson' then 6
          when 'current_risk' then 7
          else 8
        end,
        distance asc nulls last,
        created_at desc
      limit ${structuredLimit}
    `),
    db.execute<RawContextRow>(sql`
      select
        'context:' || sc.id::text as id,
        'raw_context'::text as type,
        sd.name || ' · đoạn ' || sc.ordinal::text as title,
        sc.text as body,
        sc.text as source_text,
        '/documents/' || sd.id::text || '?version=' || sdv.version::text as source_link,
        sc.metadata as attributes,
        coalesce(sc.occurred_at, sc.created_at) as created_at,
        au.id as author_id,
        au.name as author_name,
        au.active as author_active,
        t.id as team_id,
        t.name as team_name,
        sc.embedding <=> ${vecLiteral}::vector as distance,
        'raw_context'::text as structured_reason,
        sc.raw_author,
        sc.occurred_at,
        sc.confidence,
        sc.source_locator,
        sd.source_channel,
        sd.id as document_id,
        sdv.version as document_version,
        sc.ordinal as chunk_ordinal
      from source_chunks sc
      join source_document_versions sdv on sdv.id = sc.document_version_id
      join source_documents sd on sd.id = sdv.document_id
      left join users au on au.id = coalesce(sc.author_user_id, sd.authored_by)
      left join teams t on t.id = sd.team_id
      where sc.embedding is not null
        and sd.lifecycle_state = 'active'
        and sd.processing_state = 'indexed'
        and sc.lifecycle_state = 'active_unverified'
        and sc.expires_at > now()
        and (
          sd.visibility = 'org'
          or (
            sd.visibility = 'private'
            and sd.authored_by::text = ${options.viewerId}
          )
        )
        and (sc.embedding <=> ${vecLiteral}::vector) <= ${RAW_CONTEXT_MAX_DISTANCE}
      order by sc.embedding <=> ${vecLiteral}::vector, sc.occurred_at desc nulls last
      limit 12
    `),
  ]);

  const byId = new Map<string, MutableEvidence>();
  for (const row of semanticRows) mergeRow(byId, row, "semantic");
  for (const row of structuredRows) {
    if (row.structured_reason) mergeRow(byId, row, row.structured_reason);
  }

  const rawEvidence = rawRows.map(rawRowToEvidence);
  const selected = selectDualLane([...byId.values()], rawEvidence, limit);
  const canonicalSelected = selected.filter((item) => item.origin === "knowledge");
  await Promise.all([
    attachPeople(canonicalSelected),
    attachOrgOneHopLinks(canonicalSelected),
  ]);

  return selected.map((item) => {
    const { reasons, ...evidence } = item;
    return EvidenceRefSchema.parse({
      ...evidence,
      retrieval_reasons: [...reasons],
    });
  });
}
