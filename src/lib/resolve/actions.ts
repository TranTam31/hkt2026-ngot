"use server";

import { db } from "@/lib/db";
import { itemPeople, knowledgeItem, users } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";

/** Chuẩn hóa alias thô: bỏ tiền tố xưng hô đầu để lưu alias gọn. */
function cleanAlias(raw: string): string {
  const prefixes = [
    "anh ", "chị ", "chi ", "em ", "bạn ", "ban ", "cô ", "co ",
    "chú ", "chu ", "bác ", "bac ", "ông ", "ong ", "bà ", "ba ",
    "thầy ", "thay ",
  ];
  let s = raw.trim();
  const low = s.toLowerCase();
  for (const p of prefixes) {
    if (low.startsWith(p)) {
      s = s.slice(p.length).trim();
      break;
    }
  }
  return s;
}

export type ResolveActionState = { error?: string; ok?: string } | null;

async function getResolvablePerson(personId: string) {
  const [row] = await db
    .select({ id: itemPeople.id, rawName: itemPeople.rawName })
    .from(itemPeople)
    .innerJoin(knowledgeItem, eq(itemPeople.itemId, knowledgeItem.id))
    .where(
      and(
        eq(itemPeople.id, personId),
        eq(itemPeople.resolved, false),
        eq(knowledgeItem.visibility, "org"),
        eq(knowledgeItem.isCurrent, true),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Gán 1 ca item_people mơ hồ về 1 user + HỌC alias.
 * form: personId, userId, rawName, learnAlias ("on" nếu tick).
 */
export async function resolvePersonAction(
  _prev: ResolveActionState,
  form: FormData,
): Promise<ResolveActionState> {
  const me = await getCurrentUser();
  if (!me) return { error: "Phiên đăng nhập không còn hợp lệ." };

  const personId = String(form.get("personId") ?? "");
  const userId = String(form.get("userId") ?? "");
  const learn = form.get("learnAlias") === "on";

  if (!personId || !userId) {
    return { error: "Thiếu thông tin để gán." };
  }

  const person = await getResolvablePerson(personId);
  if (!person) return { error: "Mục cần gán không còn khả dụng." };
  const [targetUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!targetUser) return { error: "Thành viên được chọn không tồn tại." };

  // Chỉ cập nhật đúng dòng org-current vẫn chưa resolve; dữ liệu rawName lấy từ
  // DB, không tin field ẩn do client gửi lại.
  const updated = await db
    .update(itemPeople)
    .set({ userId, resolved: true, ambiguous: false, candidateIds: [] })
    .where(and(eq(itemPeople.id, person.id), eq(itemPeople.resolved, false)))
    .returning({ id: itemPeople.id });
  if (updated.length === 0) return { error: "Mục này vừa được người khác xử lý." };

  // 2) Học alias: thêm rawName (đã làm gọn) vào users.aliases nếu chưa có.
  if (learn && person.rawName) {
    const alias = cleanAlias(person.rawName);
    const [u] = await db
      .select({ aliases: users.aliases, name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (u) {
      const set = new Set(u.aliases ?? []);
      // Không thêm nếu trùng chính tên (vô nghĩa) hoặc đã có.
      if (alias && alias.toLowerCase() !== u.name.toLowerCase()) {
        set.add(alias);
        await db
          .update(users)
          .set({ aliases: [...set] })
          .where(eq(users.id, userId));
      }
    }
  }

  revalidatePath("/resolve");
  revalidatePath("/dashboard");
  return { ok: "Đã gán." };
}

/**
 * Đánh dấu 1 ca là NGƯỜI NGOÀI tổ chức (vendor/khách).
 * KHÔNG gán user nội bộ: userId=null, external=true, resolved=true (rời hàng đợi).
 */
export async function markExternalAction(
  _prev: ResolveActionState,
  form: FormData,
): Promise<ResolveActionState> {
  const me = await getCurrentUser();
  if (!me) return { error: "Phiên đăng nhập không còn hợp lệ." };

  const personId = String(form.get("personId") ?? "");
  if (!personId) return { error: "Thiếu thông tin." };

  const person = await getResolvablePerson(personId);
  if (!person) return { error: "Mục cần gán không còn khả dụng." };
  const updated = await db
    .update(itemPeople)
    .set({
      userId: null,
      resolved: true,
      external: true,
      ambiguous: false,
      candidateIds: [],
    })
    .where(and(eq(itemPeople.id, person.id), eq(itemPeople.resolved, false)))
    .returning({ id: itemPeople.id });
  if (updated.length === 0) return { error: "Mục này vừa được người khác xử lý." };

  revalidatePath("/resolve");
  return { ok: "Đã đánh dấu người ngoài." };
}
