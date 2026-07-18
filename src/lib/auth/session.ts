import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { users, teams } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { createSessionToken, verifySessionToken } from "./session-token";

const COOKIE = "uid";

function getSessionSecret(): string {
  const explicit = process.env.AUTH_SESSION_SECRET;
  if (explicit) return explicit;
  if (process.env.NODE_ENV !== "production") {
    const localFallback =
      process.env.WORK_INTENT_TOKEN_SECRET ?? process.env.GEMINI_API_KEY;
    if (localFallback) return localFallback;
  }
  throw new Error("Thiếu AUTH_SESSION_SECRET cho phiên đăng nhập.");
}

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
  jar.set(
    COOKIE,
    createSessionToken({ userId, secret: getSessionSecret() }),
    {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 ngày
    },
  );
}

/** Xoá phiên (đăng xuất). */
export async function clearSession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

/** Chỉ nhận userId từ cookie còn hạn và có chữ ký server hợp lệ. */
export async function getSessionUserId(): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    return verifySessionToken({ token, secret: getSessionSecret() }).userId;
  } catch {
    return null;
  }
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

  // Người đã rời vẫn tồn tại để giữ authorship, nhưng không còn là actor hợp lệ.
  if (!row || !row.active) return null;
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
