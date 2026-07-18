/**
 * Session tối giản (demo): lưu userId vào cookie httpOnly.
 * KHÔNG ký/mã hoá — chỉ đủ để phân tách người dùng khi demo.
 * ⚠️ Không dùng cho môi trường thật.
 */
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { users, teams } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

const COOKIE = "uid";

export type CurrentUser = {
  id: string;
  name: string;
  username: string | null;
  role: string | null;
  teamId: string | null;
  teamName: string | null;
  active: boolean;
};

/** Ghi cookie phiên. */
export async function setSession(userId: string) {
  const jar = await cookies();
  jar.set(COOKIE, userId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 ngày
  });
}

/** Xoá phiên (đăng xuất). */
export async function clearSession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

/** Lấy userId thô từ cookie (không query DB). */
export async function getSessionUserId(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(COOKIE)?.value ?? null;
}

/** Lấy user hiện tại (kèm team). null nếu chưa đăng nhập / user không tồn tại. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const id = await getSessionUserId();
  if (!id) return null;

  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      role: users.role,
      teamId: users.teamId,
      teamName: teams.name,
      active: users.active,
    })
    .from(users)
    .leftJoin(teams, eq(users.teamId, teams.id))
    .where(eq(users.id, id))
    .limit(1);

  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    username: row.username ?? null,
    role: row.role ?? null,
    teamId: row.teamId ?? null,
    teamName: row.teamName ?? null,
    active: row.active,
  };
}
