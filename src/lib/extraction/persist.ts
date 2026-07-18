import { db } from "@/lib/db";
import { knowledgeItem, itemPeople } from "@/lib/db/schema";
import { embed } from "@/lib/gemini/embed";
import type { ExtractedItem } from "./schema";
import type { RosterEntry } from "./prompt";
import { matchName } from "./resolve";

export type PersistOptions = {
  authoredBy?: string | null;
  teamId?: string | null;
  visibility?: "private" | "org";
  sourceLink?: string | null;
  // Cho phép seed đặt thời điểm tạo (mô phỏng timeline). Bỏ trống = now().
  createdAt?: Date | null;
  // Dedup connector (Gmail...): id gốc + hash nội dung. Đặt trên item ĐẦU
  // tiên (đại diện cho email nguồn) để chống ingest trùng.
  externalId?: string | null;
  contentHash?: string | null;
  // Roster để KHỚP TÊN bằng luật (không phó mặc LLM).
  // Có roster → dùng matchName() ghi đè kết quả LLM.
  roster?: RosterEntry[];
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PersistedItem = {
  id: string;
  type: string;
  title: string;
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

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const sourceText = it.source_span || it.body || it.title;
    // Chỉ gắn externalId/contentHash cho item ĐẦU tiên (đại diện email nguồn);
    // externalId là unique nên không thể lặp cho nhiều item cùng 1 email.
    const isFirst = i === 0;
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
        ...(isFirst && opts.externalId ? { externalId: opts.externalId } : {}),
        ...(isFirst && opts.contentHash
          ? { contentHash: opts.contentHash }
          : {}),
      })
      .returning({ id: knowledgeItem.id });

    if (it.people.length > 0) {
      await db.insert(itemPeople).values(
        it.people.map((p) => {
          // Khớp tên bằng luật nếu có roster (chắc chắn hơn LLM).
          let userId: string | null;
          if (opts.roster && opts.roster.length > 0) {
            userId = matchName(p.raw_name, opts.roster);
          } else {
            // Không có roster: fallback theo LLM + guard UUID.
            userId =
              p.resolved && p.user_id && UUID_RE.test(p.user_id)
                ? p.user_id
                : null;
          }
          return {
            itemId: row.id,
            userId,
            rawName: p.raw_name,
            relation: p.relation,
          };
        }),
      );
    }

    out.push({ id: row.id, type: it.type, title: it.title });
  }

  return out;
}
