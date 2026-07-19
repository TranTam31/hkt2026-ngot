import { db } from "@/lib/db";
import { sql } from "drizzle-orm";
import { embed } from "@/lib/gemini/embed";

export type RetrievedChunk = {
  id: string;
  type: string;
  title: string;
  body: string;
  sourceText: string;
  attributes: Record<string, unknown>;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
  distance: number;
  // Nhãn hiển thị thêm cho ngữ cảnh ÉP BUỘC (không qua semantic search),
  // vd "🎯 Việc được giao cho bạn", "📅 Milestone dự án". Xem answer.ts.
  tag?: string;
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
  return retrieveByEmbedding(qvec, k);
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
      ki.attributes,
      ki.created_at,
      u.name  as author_name,
      u.active as author_active,
      ki.embedding <=> ${vecLiteral}::vector as distance
    from knowledge_item ki
    left join users u on u.id = ki.authored_by
    where ki.embedding is not null
    order by ki.embedding <=> ${vecLiteral}::vector
    limit ${k}
  `);

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    sourceText: r.source_text,
    attributes: r.attributes ?? {},
    createdAt: r.created_at,
    authorName: r.author_name,
    authorActive: r.author_active,
    distance: Number(r.distance),
  }));
}
