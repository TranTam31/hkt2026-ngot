import { db } from "@/lib/db";
import { teams, users } from "@/lib/db/schema";
import type { CurrentUser } from "@/lib/auth/session";
import { eq } from "drizzle-orm";
import {
  CurrentActorSchema,
  RosterMemberSchema,
  type CurrentActor,
  type RosterMember,
} from "./contracts";

export function currentActorFromUser(user: CurrentUser): CurrentActor {
  return CurrentActorSchema.parse({
    id: user.id,
    name: user.name,
    role: user.role,
    team_id: user.teamId,
    team_name: user.teamName,
  });
}

/**
 * Roster cho plan review giữ cả thành viên inactive: họ vẫn có thể là tác giả của
 * quyết định/phụ thuộc lịch sử. Trạng thái active được đưa rõ cho model, không xóa.
 */
export async function getWorkIntentRoster(): Promise<RosterMember[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      aliases: users.aliases,
      teamId: users.teamId,
      teamName: teams.name,
      active: users.active,
    })
    .from(users)
    .leftJoin(teams, eq(users.teamId, teams.id));

  return rows.map((row) =>
    RosterMemberSchema.parse({
      id: row.id,
      name: row.name,
      aliases: row.aliases ?? [],
      team_id: row.teamId,
      team_name: row.teamName,
      active: row.active,
    }),
  );
}

export function getWorkIntentTokenSecret(): string {
  const explicit = process.env.WORK_INTENT_TOKEN_SECRET;
  if (explicit) return explicit;
  // Chỉ local/test được fallback để giữ setup demo gọn. Production phải tách
  // secret ký token khỏi credential gọi model.
  if (process.env.NODE_ENV !== "production" && process.env.GEMINI_API_KEY) {
    return process.env.GEMINI_API_KEY;
  }
  throw new Error("Thiếu WORK_INTENT_TOKEN_SECRET để ký workflow token.");
}
