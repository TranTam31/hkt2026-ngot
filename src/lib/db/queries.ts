import { db } from "./index";
import { users, teams, knowledgeItem } from "./schema";
import { and, eq, desc, sql } from "drizzle-orm";
import type { RosterEntry } from "@/lib/extraction/prompt";

export type ItemRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  attributes: Record<string, unknown>;
  sourceText: string;
  sourceLink: string | null;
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
  sourceLink: knowledgeItem.sourceLink,
  createdAt: knowledgeItem.createdAt,
  authorName: users.name,
  authorActive: users.active,
  teamName: teams.name,
};

function normalizeRows(rows: Array<Record<string, unknown>>): ItemRow[] {
  return rows.map((r) => ({
    id: r.id as string,
    type: r.type as string,
    title: r.title as string,
    body: (r.body as string) ?? "",
    attributes: (r.attributes as Record<string, unknown>) ?? {},
    sourceText: (r.sourceText as string) ?? "",
    sourceLink: (r.sourceLink as string) ?? null,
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
    .where(eq(knowledgeItem.type, type))
    .orderBy(desc(knowledgeItem.createdAt))
    .limit(limit);
  return normalizeRows(rows);
}

/** Tri thức chuẩn đang có hiệu lực, mới nhất trước. */
export async function getCanonicalItems(limit = 100): Promise<ItemRow[]> {
  const rows = await db
    .select(itemSelect)
    .from(knowledgeItem)
    .leftJoin(users, eq(knowledgeItem.authoredBy, users.id))
    .leftJoin(teams, eq(knowledgeItem.teamId, teams.id))
    .where(
      sql`${knowledgeItem.attributes}->>'knowledge_origin' = 'expert_curated'
        and ${knowledgeItem.attributes}->>'authority_status' = 'canonical'
        and ${knowledgeItem.attributes}->>'publication_status' = 'published'
        and ${knowledgeItem.visibility} = 'org'
        and coalesce(${knowledgeItem.attributes}->>'superseded', 'false') <> 'true'`,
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
      sql`${knowledgeItem.type} = 'blocker'
        and coalesce((${knowledgeItem.attributes}->>'resolved')::boolean, false) = false
        and coalesce((${knowledgeItem.attributes}->>'superseded')::boolean, false) = false`,
    )
    .orderBy(desc(knowledgeItem.createdAt));
  return normalizeRows(rows);
}

/** Đếm số item theo type. */
export async function countByType(): Promise<Record<string, number>> {
  const rows = await db
    .select({ type: knowledgeItem.type, n: sql<number>`count(*)::int` })
    .from(knowledgeItem)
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
    })
    .from(users)
    .leftJoin(teams, eq(users.teamId, teams.id))
    .where(eq(users.active, true));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    aliases: r.aliases ?? [],
    team: r.team,
  }));
}

/** Danh sách user cho dropdown chọn author (gồm cả người đã rời tổ chức). */
export async function listUsers() {
  return db
    .select({
      id: users.id,
      name: users.name,
      active: users.active,
      role: users.role,
    })
    .from(users)
    .orderBy(users.name);
}

/** Xác nhận attribution của nguồn chuẩn trỏ tới một thành viên đang hoạt động. */
export async function getActiveUserById(id: string) {
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      teamId: users.teamId,
    })
    .from(users)
    .where(and(eq(users.id, id), eq(users.active, true)))
    .limit(1);
  return user ?? null;
}
