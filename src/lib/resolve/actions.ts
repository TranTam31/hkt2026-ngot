"use server";

import { db } from "@/lib/db";
import { itemPeople, users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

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

/**
 * Gán 1 ca item_people mơ hồ về 1 user + HỌC alias.
 * form: personId, userId, rawName, learnAlias ("on" nếu tick).
 */
export async function resolvePersonAction(
  _prev: ResolveActionState,
  form: FormData,
): Promise<ResolveActionState> {
  const personId = String(form.get("personId") ?? "");
  const userId = String(form.get("userId") ?? "");
  const rawName = String(form.get("rawName") ?? "");
  const learn = form.get("learnAlias") === "on";

  if (!personId || !userId) {
    return { error: "Thiếu thông tin để gán." };
  }

  // 1) Cập nhật dòng item_people → đã resolve.
  await db
    .update(itemPeople)
    .set({ userId, resolved: true, ambiguous: false, candidateIds: [] })
    .where(eq(itemPeople.id, personId));

  // 2) Học alias: thêm rawName (đã làm gọn) vào users.aliases nếu chưa có.
  if (learn && rawName) {
    const alias = cleanAlias(rawName);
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
  const personId = String(form.get("personId") ?? "");
  if (!personId) return { error: "Thiếu thông tin." };

  await db
    .update(itemPeople)
    .set({
      userId: null,
      resolved: true,
      external: true,
      ambiguous: false,
      candidateIds: [],
    })
    .where(eq(itemPeople.id, personId));

  revalidatePath("/resolve");
  return { ok: "Đã đánh dấu người ngoài." };
}
