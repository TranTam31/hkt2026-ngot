/**
 * Gán username/password hash cho các user seed hiện có,
 * KHÔNG cần seed lại (tiết kiệm API). username = tên không dấu, pass = 123456.
 *   npx tsx scripts/backfill-auth.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/auth/password";

const MAP: Record<string, string> = {
  "Hạnh Mai": "hanh",
  "Sơn Vũ": "son",
  "Giang Nguyễn": "giang",
  "Minh Phạm": "minh",
};

async function main() {
  for (const [name, username] of Object.entries(MAP)) {
    const password = await hashPassword("123456");
    const res = await db
      .update(users)
      .set({ username, password })
      .where(eq(users.name, name))
      .returning({ id: users.id });
    console.log(`${name} → ${username} (${res.length ? "ok" : "không thấy user"})`);
  }
  console.log("BACKFILL AUTH DONE — mật khẩu mặc định đã được hash: 123456");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
