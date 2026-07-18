"use server";

import { db } from "@/lib/db";
import { users, teams } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { setSession, clearSession } from "./session";
import { hashPassword, passwordNeedsUpgrade, verifyPassword } from "./password";

export type AuthState = { error: string } | null;

/** Đăng ký: tạo user mới (username duy nhất) + đăng nhập luôn. */
export async function registerAction(
  _prev: AuthState,
  form: FormData,
): Promise<AuthState> {
  const name = String(form.get("name") ?? "").trim();
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const teamId = String(form.get("teamId") ?? "").trim() || null;

  if (!name || !username || !password) {
    return { error: "Vui lòng nhập đủ tên, tên đăng nhập và mật khẩu." };
  }
  if (username.length < 3) {
    return { error: "Tên đăng nhập tối thiểu 3 ký tự." };
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  if (existing.length > 0) {
    return { error: "Tên đăng nhập đã tồn tại." };
  }

  const [row] = await db
    .insert(users)
    .values({
      name,
      username,
      password: await hashPassword(password),
      teamId,
      active: true,
      aliases: [name],
    })
    .returning({ id: users.id });

  await setSession(row.id);
  redirect("/dashboard");
}

/** Đăng nhập; password plaintext legacy được nâng cấp hash ngay khi khớp. */
export async function loginAction(
  _prev: AuthState,
  form: FormData,
): Promise<AuthState> {
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");

  if (!username || !password) {
    return { error: "Nhập tên đăng nhập và mật khẩu." };
  }

  const [row] = await db
    .select({ id: users.id, password: users.password, active: users.active })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  if (!row || !row.active || !row.password || !(await verifyPassword(password, row.password))) {
    return { error: "Sai tên đăng nhập hoặc mật khẩu." };
  }

  if (passwordNeedsUpgrade(row.password)) {
    await db
      .update(users)
      .set({ password: await hashPassword(password) })
      .where(eq(users.id, row.id));
  }

  await setSession(row.id);
  redirect("/dashboard");
}

/** Đăng xuất. */
export async function logoutAction() {
  await clearSession();
  redirect("/login");
}

/** Danh sách team cho dropdown đăng ký. */
export async function listTeamsForSignup() {
  return db.select({ id: teams.id, name: teams.name }).from(teams).orderBy(teams.name);
}
