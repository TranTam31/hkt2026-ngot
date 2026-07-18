/**
 * Backfill lineage/revision cho dữ liệu đã tồn tại trước khi có cột versioning.
 * Chỉ đọc item_links.relation='supersedes', không xóa bất kỳ dữ liệu nào.
 *
 * Script cố ý dựng lại TOÀN BỘ graph trong một transaction để chạy lặp lại an
 * toàn. Với graph phân nhánh/hội tụ không thể biểu diễn thành một chuỗi version,
 * cạnh mơ hồ bị cắt và mỗi nhánh bắt đầu một lineage độc lập.
 */
import "./_env";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

type SupersedesEdge = {
  new_id: string;
  old_id: string;
  new_created_at: string | Date;
};

type VersionPlan = {
  id: string;
  versionSetId: string;
  revision: number;
  isCurrent: boolean;
  validTo: string | Date | null;
  successorIds: string[];
};

function edgeTime(edge: SupersedesEdge): number {
  return new Date(edge.new_created_at).getTime();
}

async function main() {
  const edges = await db.execute<SupersedesEdge>(sql`
    select l.from_id as new_id, l.to_id as old_id, n.created_at as new_created_at
    from item_links l
    join knowledge_item n on n.id = l.from_id
    where l.relation = 'supersedes'
    order by n.created_at asc, l.from_id asc
  `);

  const successorsByOld = new Map<string, SupersedesEdge[]>();
  const predecessorsByNew = new Map<string, SupersedesEdge[]>();
  const nodeIds = new Set<string>();
  for (const edge of edges) {
    nodeIds.add(edge.old_id);
    nodeIds.add(edge.new_id);
    successorsByOld.set(edge.old_id, [
      ...(successorsByOld.get(edge.old_id) ?? []),
      edge,
    ]);
    predecessorsByNew.set(edge.new_id, [
      ...(predecessorsByNew.get(edge.new_id) ?? []),
      edge,
    ]);
  }
  for (const group of successorsByOld.values()) {
    group.sort((a, b) => edgeTime(a) - edgeTime(b) || a.new_id.localeCompare(b.new_id));
  }

  // Chỉ cạnh 1→1 mới đủ chắc để tạo một lineage tuyến tính. Fork/merge được
  // giữ trong item_links để lý luận, nhưng không ép vào revision sequence.
  const parentByNew = new Map<string, string>();
  for (const edge of edges) {
    if (
      successorsByOld.get(edge.old_id)?.length === 1 &&
      predecessorsByNew.get(edge.new_id)?.length === 1
    ) {
      parentByNew.set(edge.new_id, edge.old_id);
    }
  }

  const plans: VersionPlan[] = [];
  for (const id of nodeIds) {
    let cursor = id;
    let revision = 1;
    const visited = new Set<string>([id]);
    while (parentByNew.has(cursor)) {
      cursor = parentByNew.get(cursor)!;
      if (visited.has(cursor)) {
        throw new Error(`Phát hiện chu kỳ supersedes tại item ${cursor}; không backfill.`);
      }
      visited.add(cursor);
      revision += 1;
    }

    const successors = successorsByOld.get(id) ?? [];
    plans.push({
      id,
      versionSetId: cursor,
      revision,
      isCurrent: successors.length === 0,
      validTo: successors[0]?.new_created_at ?? null,
      successorIds: successors.map((edge) => edge.new_id),
    });
  }

  await db.transaction(async (tx) => {
    // Tránh va partial unique index trong lúc chuyển một intermediate revision:
    // hạ mọi node trong graph trước, rồi mới dựng đúng head của từng lineage.
    for (const plan of plans) {
      await tx.execute(sql`
        update knowledge_item
        set is_current = false
        where id = ${plan.id}
      `);
    }

    for (const plan of plans) {
      const cleanAttributes = sql`attributes
        - 'superseded'
        - 'superseded_by'
        - 'superseded_by_pending'
        - 'superseded_by_candidates'`;

      if (plan.isCurrent) {
        await tx.execute(sql`
          update knowledge_item
          set version_set_id = ${plan.versionSetId}::uuid,
              revision = ${plan.revision},
              is_current = true,
              valid_to = null,
              attributes = ${cleanAttributes}
          where id = ${plan.id}
        `);
      } else if (plan.successorIds.length === 1) {
        await tx.execute(sql`
          update knowledge_item
          set version_set_id = ${plan.versionSetId}::uuid,
              revision = ${plan.revision},
              is_current = false,
              valid_to = ${plan.validTo}::timestamptz,
              attributes = ${cleanAttributes} || jsonb_build_object(
                'superseded', true,
                'superseded_by', ${plan.successorIds[0]}::text
              )
          where id = ${plan.id}
        `);
      } else {
        await tx.execute(sql`
          update knowledge_item
          set version_set_id = ${plan.versionSetId}::uuid,
              revision = ${plan.revision},
              is_current = false,
              valid_to = ${plan.validTo}::timestamptz,
              attributes = ${cleanAttributes} || jsonb_build_object(
                'superseded', true,
                'superseded_by_candidates', ${JSON.stringify(plan.successorIds)}::jsonb
              )
          where id = ${plan.id}
        `);
      }
    }
  });

  const ambiguousNodes = [...nodeIds].filter(
    (id) =>
      (successorsByOld.get(id)?.length ?? 0) > 1 ||
      (predecessorsByNew.get(id)?.length ?? 0) > 1,
  ).length;
  console.log(
    `VERSIONING BACKFILL OK — ${edges.length} edge(s), ${ambiguousNodes} ambiguous node(s) kept as graph branches`,
  );
}

main().catch((error) => {
  console.error("VERSIONING BACKFILL FAILED", error);
  process.exitCode = 1;
});
