import { db } from "./index";
import { users, teams, knowledgeItem, itemPeople } from "./schema";
import { and, eq, desc, sql, inArray, or } from "drizzle-orm";
import type { RosterEntry } from "@/lib/extraction/prompt";

export type ItemRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  attributes: Record<string, unknown>;
  sourceText: string;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
  teamName: string | null;
};

const itemSelect = {
  id: knowledgeItem.id,
  type: knowledgeItem.type,
  title: knowledgeItem.title,
  body: knowledgeItem.body,
  attributes: knowledgeItem.attributes,
  sourceText: knowledgeItem.sourceText,
  createdAt: knowledgeItem.createdAt,
  authorName: users.name,
  authorActive: users.active,
  teamName: teams.name,
};

// During the additive rollout, `is_current` is authoritative while the legacy JSON flag
// remains a defensive guard for databases that have not completed lineage backfill yet.
const notLegacySuperseded = sql<boolean>`lower(coalesce(${knowledgeItem.attributes}->>'superseded', 'false')) <> 'true'`;

function normalizeRows(rows: Array<Record<string, unknown>>): ItemRow[] {
  return rows.map((r) => ({
    id: r.id as string,
    type: r.type as string,
    title: r.title as string,
    body: (r.body as string) ?? "",
    attributes: (r.attributes as Record<string, unknown>) ?? {},
    sourceText: (r.sourceText as string) ?? "",
    createdAt: String(r.createdAt),
    authorName: (r.authorName as string) ?? null,
    authorActive: (r.authorActive as boolean) ?? null,
    teamName: (r.teamName as string) ?? null,
  }));
}

/** Lấy các item theo type, mới nhất trước. */
export async function getItemsByType(type: string, limit = 50): Promise<ItemRow[]> {
  const rows = await db
    .select(itemSelect)
    .from(knowledgeItem)
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .leftJoin(teams, eq(knowledgeItem.teamId, teams.id))
    .where(
      and(
        eq(knowledgeItem.type, type),
        eq(knowledgeItem.visibility, "org"),
        eq(knowledgeItem.isCurrent, true),
        notLegacySuperseded,
      ),
    )
    .orderBy(desc(knowledgeItem.createdAt))
    .limit(limit);
  return normalizeRows(rows);
}

/** Blockers đang MỞ (attributes.resolved khác true). */
export async function getOpenBlockers(): Promise<ItemRow[]> {
  const rows = await db
    .select(itemSelect)
    .from(knowledgeItem)
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .leftJoin(teams, eq(knowledgeItem.teamId, teams.id))
    .where(
      and(
        eq(knowledgeItem.type, "blocker"),
        eq(knowledgeItem.visibility, "org"),
        eq(knowledgeItem.isCurrent, true),
        notLegacySuperseded,
        sql<boolean>`coalesce((${knowledgeItem.attributes}->>'resolved')::boolean, false) = false`,
      ),
    )
    .orderBy(desc(knowledgeItem.createdAt));
  return normalizeRows(rows);
}

/** Đếm số item theo type. */
export async function countByType(): Promise<Record<string, number>> {
  const rows = await db
    .select({ type: knowledgeItem.type, n: sql<number>`count(*)::int` })
    .from(knowledgeItem)
    .where(
      and(
        eq(knowledgeItem.visibility, "org"),
        eq(knowledgeItem.isCurrent, true),
        notLegacySuperseded,
      ),
    )
    .groupBy(knowledgeItem.type);
  const out: Record<string, number> = {};
  for (const r of rows) out[r.type] = Number(r.n);
  return out;
}

/** Lấy danh bạ user (kèm alias + team) để nhúng vào prompt extraction. */
export async function getRoster(): Promise<RosterEntry[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      aliases: users.aliases,
      team: teams.name,
      active: users.active,
    })
    .from(users)
    .leftJoin(teams, eq(users.teamId, teams.id));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    aliases: r.aliases ?? [],
    team: r.team,
    active: r.active,
  }));
}

/** Một người liên quan tới blocker (cho radar tính tín hiệu owner đã rời). */
export type BlockerPerson = {
  rawName: string;
  relation: string;
  resolved: boolean;
  userName: string | null;
  userActive: boolean | null;
};

export type BlockerWithSignals = ItemRow & {
  people: BlockerPerson[];
};

/**
 * Lấy MỌI blocker (cả đã/chưa resolved) kèm người liên quan + active status,
 * để blocker-radar chấm điểm. Chỉ đọc DB có cấu trúc, không xử raw.
 */
export async function getBlockerSignals(): Promise<BlockerWithSignals[]> {
  const rows = await db
    .select(itemSelect)
    .from(knowledgeItem)
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .leftJoin(teams, eq(knowledgeItem.teamId, teams.id))
    .where(
      and(
        eq(knowledgeItem.type, "blocker"),
        eq(knowledgeItem.visibility, "org"),
        eq(knowledgeItem.isCurrent, true),
        notLegacySuperseded,
      ),
    )
    .orderBy(desc(knowledgeItem.createdAt));

  const items = normalizeRows(rows);
  if (items.length === 0) return [];

  // Lấy người liên quan của các blocker này trong 1 query.
  const ids = items.map((i) => i.id);
  const peopleRows = await db
    .select({
      itemId: itemPeople.itemId,
      rawName: itemPeople.rawName,
      relation: itemPeople.relation,
      resolved: itemPeople.resolved,
      userName: users.name,
      userActive: users.active,
    })
    .from(itemPeople)
    .leftJoin(users, eq(itemPeople.userId, users.id))
    .where(inArray(itemPeople.itemId, ids));

  const byItem = new Map<string, BlockerPerson[]>();
  for (const p of peopleRows) {
    const arr = byItem.get(p.itemId) ?? [];
    arr.push({
      rawName: p.rawName,
      relation: p.relation,
      resolved: p.resolved,
      userName: p.userName ?? null,
      userActive: p.userActive ?? null,
    });
    byItem.set(p.itemId, arr);
  }

  return items.map((i) => ({ ...i, people: byItem.get(i.id) ?? [] }));
}

/** Item liên quan tới 1 user, kèm vai trò của họ trong item đó. */
export type MyItemRow = ItemRow & {
  myRelations: string[]; // 'owner' | 'mentioned' | 'raised_by'
};

/**
 * Lấy các item mà user là owner HOẶC được mentioned/raised_by (qua item_people).
 * Gộp theo item (1 user có thể có nhiều vai). Mới nhất trước.
 */
export async function getItemsForUser(
  userId: string,
  limit = 100,
): Promise<MyItemRow[]> {
  const rows = await db
    .select({
      ...itemSelect,
      relation: itemPeople.relation,
    })
    .from(itemPeople)
    .innerJoin(knowledgeItem, eq(itemPeople.itemId, knowledgeItem.id))
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .leftJoin(teams, eq(knowledgeItem.teamId, teams.id))
    .where(
      and(
        eq(itemPeople.userId, userId),
        eq(knowledgeItem.isCurrent, true),
        notLegacySuperseded,
        or(
          eq(knowledgeItem.visibility, "org"),
          and(
            eq(knowledgeItem.visibility, "private"),
            eq(knowledgeItem.authoredBy, userId),
          ),
        ),
      ),
    )
    .orderBy(desc(knowledgeItem.createdAt))
    .limit(limit);

  // Gộp nhiều dòng cùng item → 1 item + mảng vai trò.
  const byId = new Map<string, MyItemRow>();
  for (const r of rows) {
    const rel = r.relation as string;
    const existing = byId.get(r.id as string);
    if (existing) {
      if (!existing.myRelations.includes(rel)) existing.myRelations.push(rel);
      continue;
    }
    const [norm] = normalizeRows([r]);
    byId.set(norm.id, { ...norm, myRelations: [rel] });
  }
  return [...byId.values()];
}

/** Danh sách user cho dropdown chọn author (gồm cả người đã rời tổ chức). */
export async function listUsers() {
  return db
    .select({
      id: users.id,
      name: users.name,
      active: users.active,
    })
    .from(users)
    .orderBy(users.name);
}

// ───── Phase 8b: hàng đợi resolve người mơ hồ ─────
export type UserOption = {
  id: string;
  name: string;
  role: string | null;
  teamName: string | null;
  active: boolean;
};

export type UnresolvedPerson = {
  id: string; // item_people.id
  rawName: string;
  relation: string;
  ambiguous: boolean;
  candidateIds: string[];
  itemId: string;
  itemType: string;
  itemTitle: string;
};

/** Mọi user (kèm team + active) cho dropdown resolve. */
export async function getAllUsers(): Promise<UserOption[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      teamName: teams.name,
      active: users.active,
    })
    .from(users)
    .leftJoin(teams, eq(users.teamId, teams.id))
    .orderBy(users.name);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    role: r.role ?? null,
    teamName: r.teamName ?? null,
    active: r.active,
  }));
}

/** Các dòng item_people chưa resolve (resolved=false), kèm thông tin item. */
export async function getUnresolvedPeople(): Promise<UnresolvedPerson[]> {
  const rows = await db
    .select({
      id: itemPeople.id,
      rawName: itemPeople.rawName,
      relation: itemPeople.relation,
      ambiguous: itemPeople.ambiguous,
      candidateIds: itemPeople.candidateIds,
      itemId: knowledgeItem.id,
      itemType: knowledgeItem.type,
      itemTitle: knowledgeItem.title,
    })
    .from(itemPeople)
    .innerJoin(knowledgeItem, eq(itemPeople.itemId, knowledgeItem.id))
    .where(
      and(
        eq(itemPeople.resolved, false),
        eq(knowledgeItem.visibility, "org"),
        eq(knowledgeItem.isCurrent, true),
        notLegacySuperseded,
      ),
    )
    .orderBy(desc(knowledgeItem.createdAt));

  return rows.map((r) => ({
    id: r.id,
    rawName: r.rawName,
    relation: r.relation,
    ambiguous: r.ambiguous,
    candidateIds: (r.candidateIds as string[]) ?? [],
    itemId: r.itemId,
    itemType: r.itemType,
    itemTitle: r.itemTitle,
  }));
}
