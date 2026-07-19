/**
 * "/summary" — Weekly Status Report TỰ ĐỘNG, RULE THUẦN (không LLM).
 *
 * Đánh trúng challenge: "Weekly status updates are gathered by hand... no
 * standardized format, no automated aggregation, no real-time visibility."
 *
 * Thay vì bắt từng người tự gõ báo cáo, hệ thống tự dựng lại báo cáo tuần
 * theo ĐÚNG 1 FORMAT CHUẨN HÓA từ chính knowledge_item đã ghi nhận (qua
 * /capture hoặc connector) — không cần ai ngồi tổng hợp thủ công.
 *
 * Không dùng LLM: đọc thẳng DB có cấu trúc → nhanh, không tốn quota, không
 * rủi ro bịa số liệu — rất hợp để demo lặp lại nhiều lần.
 */
import { db } from "@/lib/db";
import { knowledgeItem, itemPeople, users } from "@/lib/db/schema";
import { and, eq, gte, ne, desc, inArray, sql } from "drizzle-orm";

export type SummaryEvidence = {
  id: string;
  type: string;
  title: string;
  sourceText: string;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
};

export type OwnerBucket = {
  ownerName: string;
  ownerActive: boolean | null;
  decisions: SummaryEvidence[];
  statuses: SummaryEvidence[];
  actionItems: SummaryEvidence[];
  blockers: SummaryEvidence[];
  risks: SummaryEvidence[];
};

export type MilestoneRow = {
  id: string;
  order: number;
  title: string;
  status: string;
  targetDate: string | null;
  isDeadline: boolean;
};

export type WeeklySummary = {
  sinceDays: number;
  rangeFrom: string;
  rangeTo: string;
  totals: {
    decisions: number;
    statuses: number;
    actionItems: number;
    blockersNew: number;
    risks: number;
    blockersOpenTotal: number; // tồn đọng, KHÔNG giới hạn theo tuần
  };
  byOwner: OwnerBucket[];
  unowned: OwnerBucket | null; // các item trong kỳ không gắn owner rõ ràng
  milestones: MilestoneRow[];
  currentMilestone: MilestoneRow | null;
  openBlockersAll: SummaryEvidence[];
  evidence: SummaryEvidence[]; // MỌI evidence xuất hiện trong report, để trích [Nguồn N]
};

function toEvidence(r: {
  id: string;
  type: string;
  title: string;
  sourceText: string | null;
  createdAt: unknown;
  authorName: string | null;
  authorActive: boolean | null;
}): SummaryEvidence {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    sourceText: r.sourceText ?? "",
    createdAt: String(r.createdAt),
    authorName: r.authorName ?? null,
    authorActive: r.authorActive ?? null,
  };
}

/** Dựng báo cáo tuần chuẩn hóa cho `sinceDays` ngày gần nhất. */
export async function buildWeeklySummary(sinceDays = 7): Promise<WeeklySummary> {
  const cutoff = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);

  const baseSelect = {
    id: knowledgeItem.id,
    type: knowledgeItem.type,
    title: knowledgeItem.title,
    sourceText: knowledgeItem.sourceText,
    attributes: knowledgeItem.attributes,
    createdAt: knowledgeItem.createdAt,
    authorName: users.name,
    authorActive: users.active,
  };

  // 1) Mọi item KHÔNG PHẢI milestone, tạo trong kỳ.
  const rows = await db
    .select(baseSelect)
    .from(knowledgeItem)
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .where(and(gte(knowledgeItem.createdAt, cutoff), ne(knowledgeItem.type, "milestone")))
    .orderBy(desc(knowledgeItem.createdAt));

  // 2) Owner (relation='owner') của các item trên, nếu có.
  const ids = rows.map((r) => r.id);
  const ownerRows = ids.length
    ? await db
        .select({
          itemId: itemPeople.itemId,
          rawName: itemPeople.rawName,
          userName: users.name,
          userActive: users.active,
        })
        .from(itemPeople)
        .leftJoin(users, eq(itemPeople.userId, users.id))
        .where(and(inArray(itemPeople.itemId, ids), eq(itemPeople.relation, "owner")))
    : [];
  const ownerByItem = new Map(
    ownerRows.map((o) => [o.itemId, { name: o.userName ?? o.rawName, active: o.userActive ?? null }]),
  );

  const buckets = new Map<string, OwnerBucket>();
  const unowned: OwnerBucket = {
    ownerName: "(chưa gắn người phụ trách)",
    ownerActive: null,
    decisions: [],
    statuses: [],
    actionItems: [],
    blockers: [],
    risks: [],
  };
  const evidence: SummaryEvidence[] = [];

  const totals = {
    decisions: 0,
    statuses: 0,
    actionItems: 0,
    blockersNew: 0,
    risks: 0,
    blockersOpenTotal: 0,
  };

  for (const r of rows) {
    const ev = toEvidence(r);
    evidence.push(ev);
    const owner = ownerByItem.get(r.id);
    const bucket = owner
      ? buckets.get(owner.name) ??
        (() => {
          const b: OwnerBucket = {
            ownerName: owner.name,
            ownerActive: owner.active,
            decisions: [],
            statuses: [],
            actionItems: [],
            blockers: [],
            risks: [],
          };
          buckets.set(owner.name, b);
          return b;
        })()
      : unowned;

    if (r.type === "decision") {
      totals.decisions++;
      bucket.decisions.push(ev);
    } else if (r.type === "status") {
      totals.statuses++;
      bucket.statuses.push(ev);
    } else if (r.type === "action_item") {
      totals.actionItems++;
      bucket.actionItems.push(ev);
    } else if (r.type === "blocker") {
      totals.blockersNew++;
      bucket.blockers.push(ev);
    } else if (r.type === "risk") {
      totals.risks++;
      bucket.risks.push(ev);
    }
  }

  // 3) Blocker TỒN ĐỌNG — toàn bộ đang mở, không giới hạn theo tuần (điểm đau
  // "thấy được toàn cảnh thực tế", không chỉ những gì mới phát sinh tuần này).
  const openBlockerRows = await db
    .select(baseSelect)
    .from(knowledgeItem)
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .where(
      sql`${knowledgeItem.type} = 'blocker' and coalesce((${knowledgeItem.attributes}->>'resolved')::boolean, false) = false`,
    )
    .orderBy(desc(knowledgeItem.createdAt));
  const openBlockersAll = openBlockerRows.map(toEvidence);
  totals.blockersOpenTotal = openBlockersAll.length;
  for (const ev of openBlockersAll) {
    if (!evidence.some((e) => e.id === ev.id)) evidence.push(ev);
  }

  // 4) Milestone — toàn cảnh tiến độ dự án, sắp theo thứ tự.
  const milestoneRows = await db
    .select({
      id: knowledgeItem.id,
      title: knowledgeItem.title,
      attributes: knowledgeItem.attributes,
    })
    .from(knowledgeItem)
    .where(eq(knowledgeItem.type, "milestone"))
    .orderBy(sql`(${knowledgeItem.attributes}->>'milestone_order')::int`);

  const milestones: MilestoneRow[] = milestoneRows.map((m) => {
    const attrs = (m.attributes as Record<string, unknown>) ?? {};
    return {
      id: m.id,
      order: Number(attrs.milestone_order ?? 0),
      title: m.title,
      status: String(attrs.status ?? "unknown"),
      targetDate: attrs.target_date ? String(attrs.target_date) : null,
      isDeadline: attrs.is_deadline === true,
    };
  });
  const currentMilestone = milestones.find((m) => m.status === "in_progress") ?? null;

  return {
    sinceDays,
    rangeFrom: cutoff.toISOString(),
    rangeTo: new Date().toISOString(),
    totals,
    byOwner: [...buckets.values()].sort((a, b) => a.ownerName.localeCompare(b.ownerName, "vi")),
    unowned: unowned.decisions.length + unowned.statuses.length + unowned.actionItems.length + unowned.blockers.length + unowned.risks.length > 0 ? unowned : null,
    milestones,
    currentMilestone,
    openBlockersAll,
    evidence,
  };
}
