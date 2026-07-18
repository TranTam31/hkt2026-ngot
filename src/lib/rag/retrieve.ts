import { db } from "@/lib/db";
import { sql } from "drizzle-orm";
import { embed } from "@/lib/gemini/embed";
import { isCanonicalKnowledge } from "@/lib/knowledge/metadata";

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
  distance: number;
};

/**
 * Embed câu hỏi → vector search top-k trên knowledge_item.embedding (cosine).
 * Toán tử pgvector `<=>` = cosine distance (nhỏ = gần).
 */
export async function retrieve(
  question: string,
  k = 6,
): Promise<RetrievedChunk[]> {
  const qvec = await embed(question);
  const semanticPool = await retrieveByEmbedding(qvec, Math.max(k * 4, 20));
  return rerankForAnswer(semanticPool, k);
}

const MAX_ANSWER_DISTANCE = 0.72;
const CANONICAL_BOOST_MAX_DISTANCE = 0.6;
const CANONICAL_DISTANCE_BOOST = 0.08;

/**
 * Chỉ boost nguồn chuẩn sau khi semantic search đã chứng minh nó đủ liên quan.
 * Nhờ vậy một policy chuẩn nhưng sai chủ đề không lấn nguồn thường đúng câu hỏi.
 */
export function rerankForAnswer(
  chunks: RetrievedChunk[],
  k: number,
): RetrievedChunk[] {
  return chunks
    .filter((chunk) => chunk.distance <= MAX_ANSWER_DISTANCE)
    .map((chunk) => ({
      chunk,
      score:
        chunk.distance -
        (isCanonicalKnowledge(chunk.attributes) &&
        chunk.distance <= CANONICAL_BOOST_MAX_DISTANCE
          ? CANONICAL_DISTANCE_BOOST
          : 0),
    }))
    .sort((a, b) => a.score - b.score || a.chunk.distance - b.chunk.distance)
    .slice(0, k)
    .map(({ chunk }) => chunk);
}

/** Như retrieve nhưng nhận sẵn embedding (tránh embed lại). */
export async function retrieveByEmbedding(
  qvec: number[],
  k = 6,
): Promise<RetrievedChunk[]> {
  // pgvector nhận literal dạng '[0.1,0.2,...]'.
  const vecLiteral = `[${qvec.join(",")}]`;

  const rows = await db.execute<{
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
    distance: number;
  }>(sql`
    select
      ki.id,
      ki.type,
      ki.title,
      ki.body,
      ki.source_text,
      ki.source_link,
      ki.attributes,
      ki.created_at,
      u.name  as author_name,
      u.active as author_active,
      ki.embedding <=> ${vecLiteral}::vector as distance
    from knowledge_item ki
    left join users u on u.id = ki.authored_by
    where ki.embedding is not null
      and ki.visibility = 'org'
      and coalesce(ki.attributes->>'superseded', 'false') <> 'true'
      and (
        coalesce(ki.attributes->>'authority_status', '') <> 'canonical'
        or ki.attributes->>'publication_status' = 'published'
      )
    order by ki.embedding <=> ${vecLiteral}::vector
    limit ${k}
  `);

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    sourceText: r.source_text,
    sourceLink: r.source_link,
    attributes: r.attributes ?? {},
    createdAt: r.created_at,
    authorName: r.author_name,
    authorActive: r.author_active,
    distance: Number(r.distance),
  }));
}
