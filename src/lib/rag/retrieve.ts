import { db } from "@/lib/db";
import { itemLinks, itemPeople, knowledgeItem, teams, users } from "@/lib/db/schema";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { embed } from "@/lib/gemini/embed";
import {
  assertRetrievalViewerId,
  type RetrievalViewerId,
} from "./access";
import {
  buildLexicalTsQuery,
  inferRetrievalMode,
  type RetrievalMode,
} from "./query";
import { stripPrivateProvenance } from "@/lib/ingestion/promotion-policy";

export { inferRetrievalMode } from "./query";
export type { RetrievalMode } from "./query";

export type RetrievalOptions = {
  /** null là org-only; caller có user phải truyền id để thấy private của chính mình. */
  viewerId: RetrievalViewerId;
  mode?: RetrievalMode;
  maxDistance?: number;
};

export type RetrievedPerson = {
  rawName: string;
  relation: string;
  userName: string | null;
  userActive: boolean | null;
};

export type RetrievedRelation = {
  relation: string;
  direction: "outgoing" | "incoming";
  itemId: string;
  itemType: string;
  itemTitle: string;
};

export type RetrievedChunk = {
  id: string;
  type: string;
  title: string;
  body: string;
  sourceText: string;
  sourceLink: string | null;
  attributes: Record<string, unknown>;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
  teamName: string | null;
  versionSetId: string;
  revision: number;
  isCurrent: boolean;
  validTo: string | null;
  documentId: string | null;
  documentVersionId: string | null;
  sourceName: string | null;
  sourceVersion: number | null;
  sourceLocator: Record<string, unknown>;
  people: RetrievedPerson[];
  relations: RetrievedRelation[];
  distance: number;
  lexicalScore: number;
  retrievalScore: number;
  sourceNumber?: number;
};

type RetrievedDatabaseRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  source_text: string;
  source_link: string | null;
  attributes: Record<string, unknown>;
  created_at: string;
  author_name: string | null;
  author_active: boolean | null;
  team_name: string | null;
  version_set_id: string;
  revision: number;
  is_current: boolean;
  valid_to: string | null;
  document_id: string | null;
  document_version_id: string | null;
  source_name: string | null;
  source_version: number | null;
  source_locator: Record<string, unknown> | null;
  distance: number;
  lexical_score?: number;
};

const DEFAULT_MAX_DISTANCE = 0.68;
const MIN_LEXICAL_SCORE = 0.035;
const RRF_K = 60;

function versionFilter(mode: RetrievalMode) {
  const published = sql`coalesce(ki.attributes->>'publication_state', 'published') <> 'quarantined_unverified'`;
  return mode === "history"
    ? published
    : sql`${published} and ki.is_current = true and coalesce(ki.attributes->>'superseded', 'false') <> 'true'`;
}

function itemAccessFilter(viewerId: RetrievalViewerId) {
  return viewerId
    ? sql`(
        ki.visibility = 'org'
        or (ki.visibility = 'private' and ki.authored_by = ${viewerId})
      )`
    : sql`ki.visibility = 'org'`;
}

function documentAccessFilter(viewerId: RetrievalViewerId) {
  return viewerId
    ? sql`(
        sd.lifecycle_state = 'active'
        and sd.processing_state <> 'failed'
        and (
          sd.visibility = 'org'
          or (sd.visibility = 'private' and sd.authored_by = ${viewerId})
        )
      )`
    : sql`(
        sd.lifecycle_state = 'active'
        and sd.processing_state <> 'failed'
        and sd.visibility = 'org'
      )`;
}

function databaseRowToChunk(row: RetrievedDatabaseRow): RetrievedChunk {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    sourceText: row.source_text,
    sourceLink: row.source_link,
    attributes: stripPrivateProvenance(row.attributes ?? {}),
    createdAt: row.created_at,
    authorName: row.author_name,
    authorActive: row.author_active,
    teamName: row.team_name,
    versionSetId: row.version_set_id,
    revision: Number(row.revision),
    isCurrent: row.is_current,
    validTo: row.valid_to,
    documentId: row.document_id,
    documentVersionId: row.document_version_id,
    sourceName: row.source_name,
    sourceVersion: row.source_version === null ? null : Number(row.source_version),
    sourceLocator: row.source_locator ?? {},
    people: [],
    relations: [],
    distance: Number(row.distance),
    lexicalScore: Number(row.lexical_score ?? 0),
    retrievalScore: 0,
  };
}

/** Embed câu hỏi → vector search + mở rộng một hop quan hệ có giới hạn. */
export async function retrieve(
  question: string,
  k = 6,
  options: RetrievalOptions,
): Promise<RetrievedChunk[]> {
  assertRetrievalViewerId(options.viewerId);
  const qvec = await embed(question);
  const mode = options.mode ?? inferRetrievalMode(question);
  const candidateLimit = Math.max(k * 3, 18);
  const scopedOptions = { ...options, mode };
  const [semantic, lexical] = await Promise.all([
    retrieveByEmbedding(qvec, candidateLimit, scopedOptions),
    retrieveByLexical(question, qvec, candidateLimit, scopedOptions),
  ]);
  // Generic Ask chỉ đọc tri thức canonical. Raw/unverified context có lane riêng
  // trong Plan Review để không thể bị diễn giải như sự thật tổ chức.
  const base = mergeHybridCandidates(semantic, lexical).slice(0, k);
  return expandLinkedContext(
    base,
    mode === "history" ? Math.min(8, k + 2) : Math.min(4, k),
    scopedOptions,
  );
}

/** Như retrieve nhưng nhận sẵn embedding (reconcile luôn gọi mode=current). */
export async function retrieveByEmbedding(
  qvec: number[],
  k = 6,
  options: RetrievalOptions,
): Promise<RetrievedChunk[]> {
  assertRetrievalViewerId(options.viewerId);
  const vecLiteral = `[${qvec.join(",")}]`;
  const mode = options.mode ?? "current";
  const maxDistance = options.maxDistance ?? DEFAULT_MAX_DISTANCE;

  const rows = await db.execute<RetrievedDatabaseRow>(sql`
    select
      ki.id,
      ki.type,
      ki.title,
      ki.body,
      coalesce(
        nullif(ki.source_text, ''),
        nullif(ki.attributes->>'source_excerpt', ''),
        ki.body,
        ki.title
      ) as source_text,
      case
        when ki.attributes ? 'source_document_id' then null
        else ki.source_link
      end as source_link,
      ki.attributes,
      ki.created_at,
      u.name as author_name,
      u.active as author_active,
      t.name as team_name,
      ki.version_set_id,
      ki.revision,
      ki.is_current,
      ki.valid_to,
      null::uuid as document_id,
      null::uuid as document_version_id,
      null::text as source_name,
      null::integer as source_version,
      '{}'::jsonb as source_locator,
      ki.embedding <=> ${vecLiteral}::vector as distance
    from knowledge_item ki
    left join users u on u.id = ki.authored_by
    left join teams t on t.id = ki.team_id
    where ki.embedding is not null
      and ${itemAccessFilter(options.viewerId)}
      and ${versionFilter(mode)}
      and (ki.embedding <=> ${vecLiteral}::vector) <= ${maxDistance}
    order by ki.embedding <=> ${vecLiteral}::vector
    limit ${k}
  `);

  return rows.map(databaseRowToChunk);
}

/**
 * Candidate ưu tiên khi nhập phiên bản mới của một tài liệu: luôn đưa các item
 * thuộc bản hiện tại của CHÍNH tài liệu đó vào reconcile, kể cả khi câu chữ mới
 * khác xa vector search toàn cục. ACL được áp dụng trước khi đọc source excerpt.
 */
export async function retrieveDocumentItemsByEmbedding(
  documentId: string,
  qvec: number[],
  k: number,
  documentViewerId: RetrievalViewerId,
  knowledgeViewerId: RetrievalViewerId = null,
): Promise<RetrievedChunk[]> {
  assertRetrievalViewerId(documentViewerId);
  assertRetrievalViewerId(knowledgeViewerId);
  const vecLiteral = `[${qvec.join(",")}]`;
  const rows = await db.execute<RetrievedDatabaseRow>(sql`
    select
      ki.id,
      ki.type,
      ki.title,
      ki.body,
      dvi.source_excerpt as source_text,
      '/documents/' || sd.id::text || '?version=' || sdv.version::text as source_link,
      ki.attributes,
      ki.created_at,
      u.name as author_name,
      u.active as author_active,
      t.name as team_name,
      ki.version_set_id,
      ki.revision,
      ki.is_current,
      ki.valid_to,
      sd.id as document_id,
      sdv.id as document_version_id,
      sd.name as source_name,
      sdv.version as source_version,
      dvi.source_locator,
      case
        when ki.embedding is null then 1
        else ki.embedding <=> ${vecLiteral}::vector
      end as distance
    from document_version_items dvi
    join source_document_versions sdv on sdv.id = dvi.document_version_id
    join source_documents sd on sd.id = sdv.document_id
    join knowledge_item ki on ki.id = dvi.item_id
    left join users u on u.id = ki.authored_by
    left join teams t on t.id = ki.team_id
    where sd.id = ${documentId}::uuid
      and sdv.version = sd.latest_version
      and ki.is_current = true
      and coalesce(ki.attributes->>'publication_state', 'published') <> 'quarantined_unverified'
      and coalesce(ki.attributes->>'superseded', 'false') <> 'true'
      and sd.lifecycle_state = 'active'
      and sd.processing_state <> 'failed'
      and ${documentAccessFilter(documentViewerId)}
      and ${itemAccessFilter(knowledgeViewerId)}
    order by distance asc, ki.created_at desc
    limit ${k}
  `);
  return rows.map(databaseRowToChunk);
}

async function retrieveByLexical(
  question: string,
  qvec: number[],
  k: number,
  options: RetrievalOptions,
): Promise<RetrievedChunk[]> {
  const lexicalQuery = buildLexicalTsQuery(question);
  if (!lexicalQuery) return [];

  const vecLiteral = `[${qvec.join(",")}]`;
  const mode = options.mode ?? "current";
  const searchDocument = sql`(
    setweight(to_tsvector('simple', coalesce(ki.title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(ki.body, '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(ki.source_text, '')), 'C')
  )`;
  const searchQuery = sql`to_tsquery('simple', ${lexicalQuery})`;
  const lexicalScore = sql`ts_rank_cd(${searchDocument}, ${searchQuery}, 32)`;

  const rows = await db.execute<RetrievedDatabaseRow>(sql`
    select
      ki.id,
      ki.type,
      ki.title,
      ki.body,
      coalesce(
        nullif(ki.source_text, ''),
        nullif(ki.attributes->>'source_excerpt', ''),
        ki.body,
        ki.title
      ) as source_text,
      case
        when ki.attributes ? 'source_document_id' then null
        else ki.source_link
      end as source_link,
      ki.attributes,
      ki.created_at,
      u.name as author_name,
      u.active as author_active,
      t.name as team_name,
      ki.version_set_id,
      ki.revision,
      ki.is_current,
      ki.valid_to,
      null::uuid as document_id,
      null::uuid as document_version_id,
      null::text as source_name,
      null::integer as source_version,
      '{}'::jsonb as source_locator,
      case
        when ki.embedding is null then 1
        else ki.embedding <=> ${vecLiteral}::vector
      end as distance,
      ${lexicalScore} as lexical_score
    from knowledge_item ki
    left join users u on u.id = ki.authored_by
    left join teams t on t.id = ki.team_id
    where ${itemAccessFilter(options.viewerId)}
      and ${versionFilter(mode)}
      and ${searchDocument} @@ ${searchQuery}
      and ${lexicalScore} >= ${MIN_LEXICAL_SCORE}
    order by ${lexicalScore} desc, distance asc
    limit ${k}
  `);

  return rows.map(databaseRowToChunk);
}

function mergeHybridCandidates(
  semantic: RetrievedChunk[],
  lexical: RetrievedChunk[],
): RetrievedChunk[] {
  const merged = new Map<
    string,
    {
      chunk: RetrievedChunk;
      semanticRank: number | null;
      lexicalRank: number | null;
      lexicalScore: number;
    }
  >();

  semantic.forEach((chunk, index) => {
    merged.set(chunk.id, {
      chunk,
      semanticRank: index + 1,
      lexicalRank: null,
      lexicalScore: 0,
    });
  });
  lexical.forEach((chunk, index) => {
    const existing = merged.get(chunk.id);
    if (existing) {
      existing.lexicalRank = index + 1;
      existing.lexicalScore = chunk.lexicalScore;
    } else {
      merged.set(chunk.id, {
        chunk,
        semanticRank: null,
        lexicalRank: index + 1,
        lexicalScore: chunk.lexicalScore,
      });
    }
  });

  return [...merged.values()]
    .map(({ chunk, semanticRank, lexicalRank, lexicalScore }) => ({
      ...chunk,
      lexicalScore,
      retrievalScore:
        (semanticRank === null ? 0 : 1 / (RRF_K + semanticRank)) +
        (lexicalRank === null ? 0 : 1 / (RRF_K + lexicalRank)),
    }))
    .sort((a, b) => {
      if (a.retrievalScore !== b.retrievalScore) {
        return b.retrievalScore - a.retrievalScore;
      }
      if (a.lexicalScore !== b.lexicalScore) {
        return b.lexicalScore - a.lexicalScore;
      }
      return a.distance - b.distance;
    });
}

type StoredItemRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  sourceText: string;
  sourceLink: string | null;
  attributes: Record<string, unknown>;
  createdAt: Date;
  authorName: string | null;
  authorActive: boolean | null;
  teamName: string | null;
  versionSetId: string;
  revision: number;
  isCurrent: boolean;
  validTo: Date | null;
};

function storedRowToChunk(row: StoredItemRow): RetrievedChunk {
  // Neighbor lookup has no source-document join. Never trust denormalized
  // provenance metadata here: it could identify a source the viewer cannot read.
  const rawAttributes = { ...(row.attributes ?? {}) };
  const hasDocumentProvenance =
    typeof rawAttributes.source_document_id === "string";
  const attributes = stripPrivateProvenance(rawAttributes);
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body ?? "",
    sourceText:
      row.sourceText.trim() ||
      (typeof rawAttributes.source_excerpt === "string"
        ? rawAttributes.source_excerpt
        : ""),
    sourceLink: hasDocumentProvenance ? null : row.sourceLink,
    attributes,
    createdAt: String(row.createdAt),
    authorName: row.authorName,
    authorActive: row.authorActive,
    teamName: row.teamName,
    versionSetId: row.versionSetId,
    revision: Number(row.revision),
    isCurrent: row.isCurrent,
    validTo: row.validTo ? row.validTo.toISOString() : null,
    documentId: null,
    documentVersionId: null,
    sourceName: null,
    sourceVersion: null,
    sourceLocator: {},
    people: [],
    relations: [],
    distance: 1,
    lexicalScore: 0,
    retrievalScore: 0,
  };
}

function drizzleItemAccessFilter(viewerId: RetrievalViewerId) {
  if (!viewerId) return eq(knowledgeItem.visibility, "org");
  return or(
    eq(knowledgeItem.visibility, "org"),
    and(
      eq(knowledgeItem.visibility, "private"),
      eq(knowledgeItem.authoredBy, viewerId),
    ),
  );
}

/** Mở rộng top-k bằng item nối trực tiếp để model lý luận trên provenance graph. */
async function expandLinkedContext(
  base: RetrievedChunk[],
  maxNeighbors: number,
  options: RetrievalOptions,
): Promise<RetrievedChunk[]> {
  if (base.length === 0) return [];

  const baseIds = base.map((item) => item.id);
  const links = await db
    .select({
      fromId: itemLinks.fromId,
      toId: itemLinks.toId,
      relation: itemLinks.relation,
    })
    .from(itemLinks)
    .where(or(inArray(itemLinks.fromId, baseIds), inArray(itemLinks.toId, baseIds)));

  const baseSet = new Set(baseIds);
  const currentBaseSet = new Set(
    base.filter((item) => item.isCurrent).map((item) => item.id),
  );
  const historicalExplanationIds = new Set(
    options.mode === "history"
      ? []
      : links
          .filter(
            (link) =>
              link.relation === "supersedes" && currentBaseSet.has(link.fromId),
          )
          .map((link) => link.toId),
  );
  const neighborIds: string[] = [];
  // Ưu tiên predecessor của revision hiện hành để giải thích "vì sao đổi";
  // item này vẫn được gắn isCurrent=false trong context, không lẫn thành hiện trạng.
  const orderedLinks = [...links].sort((left, right) => {
    const priority = (link: (typeof links)[number]) =>
      link.relation === "supersedes" && currentBaseSet.has(link.fromId) ? 0 : 1;
    return priority(left) - priority(right);
  });
  for (const link of orderedLinks) {
    const candidate = baseSet.has(link.fromId) ? link.toId : link.fromId;
    if (!baseSet.has(candidate) && !neighborIds.includes(candidate)) {
      neighborIds.push(candidate);
      if (neighborIds.length >= maxNeighbors) break;
    }
  }

  let neighbors: RetrievedChunk[] = [];
  if (neighborIds.length > 0) {
    const currentNeighborFilter = and(
      eq(knowledgeItem.isCurrent, true),
      sql`coalesce(${knowledgeItem.attributes}->>'publication_state', 'published') <> 'quarantined_unverified'`,
      sql`coalesce(${knowledgeItem.attributes}->>'superseded', 'false') <> 'true'`,
    );
    const explanationIds = [...historicalExplanationIds].filter((id) =>
      neighborIds.includes(id),
    );
    const modeFilter =
      options.mode === "history"
        ? undefined
        : explanationIds.length > 0
          ? or(
              currentNeighborFilter,
              inArray(knowledgeItem.id, explanationIds),
            )
          : currentNeighborFilter;
    const rows = await db
      .select({
        id: knowledgeItem.id,
        type: knowledgeItem.type,
        title: knowledgeItem.title,
        body: knowledgeItem.body,
        sourceText: knowledgeItem.sourceText,
        sourceLink: knowledgeItem.sourceLink,
        attributes: knowledgeItem.attributes,
        createdAt: knowledgeItem.createdAt,
        authorName: users.name,
        authorActive: users.active,
        teamName: teams.name,
        versionSetId: knowledgeItem.versionSetId,
        revision: knowledgeItem.revision,
        isCurrent: knowledgeItem.isCurrent,
        validTo: knowledgeItem.validTo,
      })
      .from(knowledgeItem)
      .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
      .leftJoin(teams, eq(knowledgeItem.teamId, teams.id))
      .where(
        and(
          inArray(knowledgeItem.id, neighborIds),
          drizzleItemAccessFilter(options.viewerId),
          modeFilter,
        ),
      );
    neighbors = rows.map((row) => storedRowToChunk(row));
  }

  const chunks = [...base, ...neighbors];
  const allIds = chunks.map((item) => item.id);
  const itemById = new Map(chunks.map((item) => [item.id, item]));

  const [peopleRows, allLinks] = await Promise.all([
    db
      .select({
        itemId: itemPeople.itemId,
        rawName: itemPeople.rawName,
        relation: itemPeople.relation,
        userName: users.name,
        userActive: users.active,
      })
      .from(itemPeople)
      .leftJoin(users, eq(itemPeople.userId, users.id))
      .where(inArray(itemPeople.itemId, allIds)),
    db
      .select({
        fromId: itemLinks.fromId,
        toId: itemLinks.toId,
        relation: itemLinks.relation,
      })
      .from(itemLinks)
      .where(or(inArray(itemLinks.fromId, allIds), inArray(itemLinks.toId, allIds))),
  ]);

  for (const person of peopleRows) {
    itemById.get(person.itemId)?.people.push({
      rawName: person.rawName,
      relation: person.relation,
      userName: person.userName ?? null,
      userActive: person.userActive ?? null,
    });
  }

  for (const link of allLinks) {
    const from = itemById.get(link.fromId);
    const to = itemById.get(link.toId);
    if (from && to) {
      from.relations.push({
        relation: link.relation,
        direction: "outgoing",
        itemId: to.id,
        itemType: to.type,
        itemTitle: to.title,
      });
      to.relations.push({
        relation: link.relation,
        direction: "incoming",
        itemId: from.id,
        itemType: from.type,
        itemTitle: from.title,
      });
    }
  }

  return chunks;
}
