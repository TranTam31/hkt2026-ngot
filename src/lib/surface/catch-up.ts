/**
 * "Catch Me Up" — tự động dựng lại BỨC TRANH CHUNG kể từ một mốc thời gian.
 *
 * Đánh trúng nỗi đau: "mỗi tuần phải dựng lại bức tranh chung một cách thủ công".
 * Rất hợp NPO dùng tình nguyện viên: người mới / người quay lại sau kỳ nghỉ chỉ
 * cần bấm "có gì mới" thay vì đọc lại hàng nghìn tin nhắn.
 *
 * RULE thuần (không LLM): đọc knowledge_item theo created_at + item_links.
 */
import { db } from "@/lib/db";
import { knowledgeItem, itemLinks, users } from "@/lib/db/schema";
import { and, eq, gte, desc, inArray } from "drizzle-orm";

export type ChangeItem = {
  id: string;
  type: string;
  title: string;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
  supersededTitle: string | null; // nếu item này thay thế 1 quyết định cũ
};

export type CatchUp = {
  sinceDays: number;
  newDecisions: ChangeItem[];
  newBlockers: ChangeItem[];
  resolvedBlockers: ChangeItem[];
  superseded: ChangeItem[]; // quyết định mới đã thay thế cái cũ
  otherCount: number; // status/action_item/... khác trong kỳ
};

function iso(v: unknown): string {
  return String(v);
}

/** Gom mọi thay đổi trong `sinceDays` ngày gần nhất. */
export async function getChangesSince(sinceDays = 7): Promise<CatchUp> {
  const cutoff = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);

  const rows = await db
    .select({
      id: knowledgeItem.id,
      type: knowledgeItem.type,
      title: knowledgeItem.title,
      attributes: knowledgeItem.attributes,
      createdAt: knowledgeItem.createdAt,
      authorName: users.name,
      authorActive: users.active,
    })
    .from(knowledgeItem)
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .where(gte(knowledgeItem.createdAt, cutoff))
    .orderBy(desc(knowledgeItem.createdAt));

  // Map id→title để hiển thị "thay thế quyết định X".
  const titleById = new Map(rows.map((r) => [r.id, r.title]));

  // Các link supersedes có from nằm trong kỳ.
  const idsInRange = rows.map((r) => r.id);
  const supersedeLinks = idsInRange.length
    ? await db
        .select({ fromId: itemLinks.fromId, toId: itemLinks.toId })
        .from(itemLinks)
        .where(
          and(
            eq(itemLinks.relation, "supersedes"),
            inArray(itemLinks.fromId, idsInRange),
          ),
        )
    : [];
  const supersedeTargetByFrom = new Map(
    supersedeLinks.map((l) => [l.fromId, l.toId]),
  );

  const toChange = (r: (typeof rows)[number]): ChangeItem => {
    const targetId = supersedeTargetByFrom.get(r.id);
    return {
      id: r.id,
      type: r.type,
      title: r.title,
      createdAt: iso(r.createdAt),
      authorName: r.authorName ?? null,
      authorActive: r.authorActive ?? null,
      supersededTitle: targetId ? titleById.get(targetId) ?? null : null,
    };
  };

  const newDecisions: ChangeItem[] = [];
  const newBlockers: ChangeItem[] = [];
  const resolvedBlockers: ChangeItem[] = [];
  const superseded: ChangeItem[] = [];
  let otherCount = 0;

  for (const r of rows) {
    const c = toChange(r);
    if (c.supersededTitle) superseded.push(c);

    if (r.type === "decision") {
      if (!c.supersededTitle) newDecisions.push(c);
    } else if (r.type === "blocker") {
      const resolved = (r.attributes as Record<string, unknown>)?.resolved === true;
      if (resolved) resolvedBlockers.push(c);
      else newBlockers.push(c);
    } else {
      otherCount++;
    }
  }

  return {
    sinceDays,
    newDecisions,
    newBlockers,
    resolvedBlockers,
    superseded,
    otherCount,
  };
}
