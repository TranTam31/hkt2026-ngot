import { db } from "./index";
import { users, teams } from "./schema";
import { eq } from "drizzle-orm";
import type { RosterEntry } from "@/lib/extraction/prompt";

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
    })
    .from(users)
    .orderBy(users.name);
}
