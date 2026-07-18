import { db } from "@/lib/db";
import { knowledgeItem, itemPeople } from "@/lib/db/schema";
import { embed } from "@/lib/gemini/embed";
import type { ExtractedItem } from "./schema";
import type { RosterEntry } from "./prompt";
import { resolveName } from "./resolve";

export type PersistOptions = {
  authoredBy?: string | null;
  teamId?: string | null;
  visibility?: "private" | "org";
  sourceLink?: string | null;
  // Cho phép seed đặt thời điểm tạo (mô phỏng timeline). Bỏ trống = now().
  createdAt?: Date | null;
  // Roster để HẬU KIỂM entity resolution bằng luật (không phó mặc LLM).
  // Có roster → dùng resolveName() ghi đè kết quả LLM.
  roster?: RosterEntry[];
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PersistedItem = {
  id: string;
  type: string;
  title: string;
  unresolvedPeople: number;
};

/**
 * Ghi các item đã bóc vào DB: tạo embedding + insert knowledge_item + item_people.
 * Luôn giữ source_text (dùng source_span) và raw_name (chống mất thông tin).
 */
export async function persistItems(
  items: ExtractedItem[],
  opts: PersistOptions = {},
): Promise<PersistedItem[]> {
  const out: PersistedItem[] = [];

  for (const it of items) {
    const sourceText = it.source_span || it.body || it.title;
    // Embedding dựa trên nội dung có ý nghĩa nhất.
    const embedding = await embed(
      [it.title, it.body, sourceText].filter(Boolean).join("\n"),
    );

    const [row] = await db
      .insert(knowledgeItem)
      .values({
        type: it.type,
        title: it.title,
        body: it.body,
        attributes: it.attributes,
        sourceText,
        sourceLink: opts.sourceLink ?? null,
        authoredBy: opts.authoredBy ?? null,
        teamId: opts.teamId ?? null,
        visibility: opts.visibility ?? "org",
        embedding,
        ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
      })
      .returning({ id: knowledgeItem.id });

    let unresolved = 0;
    if (it.people.length > 0) {
      await db.insert(itemPeople).values(
        it.people.map((p) => {
          // HẬU KIỂM bằng luật nếu có roster (chắc chắn hơn LLM).
          if (opts.roster && opts.roster.length > 0) {
            const r = resolveName(p.raw_name, opts.roster);
            if (!r.resolved) unresolved++;
            return {
              itemId: row.id,
              userId: r.userId,
              rawName: p.raw_name,
              relation: p.relation,
              resolved: r.resolved,
              ambiguous: r.ambiguous,
              candidateIds: r.candidateIds,
            };
          }
          // Không có roster: fallback theo LLM + guard UUID.
          const validId =
            p.resolved && p.user_id && UUID_RE.test(p.user_id)
              ? p.user_id
              : null;
          if (!validId) unresolved++;
          return {
            itemId: row.id,
            userId: validId,
            rawName: p.raw_name,
            relation: p.relation,
            resolved: !!validId,
            ambiguous: false,
            candidateIds: [] as string[],
          };
        }),
      );
    }

    out.push({
      id: row.id,
      type: it.type,
      title: it.title,
      unresolvedPeople: unresolved,
    });
  }

  return out;
}
