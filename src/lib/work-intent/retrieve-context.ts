/**
 * Gom bằng chứng liên quan tới một kế hoạch nháp — CHỈ đọc canonical knowledge
 * (knowledge_item). Bản rút gọn: dùng queries main, không có raw-context lane.
 */
import { embed } from "@/lib/gemini/embed";
import { retrieveByEmbedding } from "@/lib/rag/retrieve";
import { getOpenBlockers, getItemsByType, type ItemRow } from "@/lib/db/queries";
import type { EvidenceRef, PlanProfile, RetrievalReason } from "./contracts";

/** Text để embed: gộp mục tiêu + hành động + phạm vi ảnh hưởng. */
export function buildPlanSearchText(plan: PlanProfile): string {
  return [
    plan.objective,
    ...plan.planned_actions,
    ...plan.deliverables,
    ...plan.affected_areas,
    ...plan.dependencies,
  ]
    .filter(Boolean)
    .join("\n");
}

function itemRowToEvidence(row: ItemRow, reasons: RetrievalReason[], distance: number | null): EvidenceRef {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    source_text: row.sourceText,
    source_link: null,
    attributes: row.attributes ?? {},
    created_at: row.createdAt,
    author: row.authorName
      ? { id: "", name: row.authorName, active: row.authorActive ?? true }
      : null,
    team: row.teamName ? { id: "", name: row.teamName } : null,
    people: [],
    links: [],
    distance,
    retrieval_reasons: reasons,
  };
}

export type RetrievePlanContextInput = {
  plan: PlanProfile;
  maxEvidence?: number;
};

/**
 * Trả về bằng chứng đã khử trùng lặp: semantic hits + blocker đang mở +
 * decision/risk/status hiện hành. Mỗi item ghi lý do được lấy ra.
 */
export async function retrievePlanContext(
  input: RetrievePlanContextInput,
): Promise<EvidenceRef[]> {
  const maxEvidence = input.maxEvidence ?? 12;
  const byId = new Map<string, EvidenceRef>();

  const addReason = (row: ItemRow, reason: RetrievalReason, distance: number | null) => {
    const existing = byId.get(row.id);
    if (existing) {
      if (!existing.retrieval_reasons.includes(reason)) {
        existing.retrieval_reasons.push(reason);
      }
      if (distance !== null && (existing.distance === null || distance < existing.distance)) {
        existing.distance = distance;
      }
      return;
    }
    byId.set(row.id, itemRowToEvidence(row, [reason], distance));
  };

  // 1) Semantic — điều gì trong kho gần với kế hoạch này nhất.
  const searchText = buildPlanSearchText(input.plan);
  if (searchText.trim()) {
    const qvec = await embed(searchText);
    const hits = await retrieveByEmbedding(qvec, 8);
    for (const h of hits) {
      addReason(
        {
          id: h.id,
          type: h.type,
          title: h.title,
          body: h.body,
          attributes: h.attributes,
          sourceText: h.sourceText,
          createdAt: h.createdAt,
          authorName: h.authorName,
          authorActive: h.authorActive,
          teamName: null,
        },
        "semantic",
        h.distance,
      );
    }
  }

  // 2) Blocker đang mở — luôn đưa vào để rà "hard_blocker".
  for (const b of await getOpenBlockers()) addReason(b, "open_blocker", null);

  // 3) Decision / risk / status hiện hành (giới hạn để prompt gọn).
  for (const d of await getItemsByType("decision", 8)) addReason(d, "current_decision", null);
  for (const r of await getItemsByType("risk", 5)) addReason(r, "current_risk", null);
  for (const s of await getItemsByType("status", 5)) addReason(s, "recent_status", null);

  // Ưu tiên: có distance (semantic) trước, rồi mới các nguồn luật.
  const all = [...byId.values()].sort((a, b) => {
    const da = a.distance ?? 99;
    const db = b.distance ?? 99;
    return da - db;
  });
  return all.slice(0, maxEvidence);
}
