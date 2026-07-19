/**
 * Gán username/password (plaintext, demo) cho các user seed hiện có,
 * KHÔNG cần seed lại (tiết kiệm API). username = tên không dấu, pass = 123456.
 *   npx tsx scripts/backfill-auth.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

const MAP: Record<string, string> = {
  "Hạnh Mai": "hanh",
  "Khôi Nguyễn": "khoi",
  "Trang Lê": "trang",
  "Bình An Võ": "binhan",
};

async function main() {
  for (const [name, username] of Object.entries(MAP)) {
    const res = await db
      .update(users)
      .set({ username, password: "123456" })
      .where(eq(users.name, name))
      .returning({ id: users.id });
    console.log(`${name} → ${username} (${res.length ? "ok" : "không thấy user"})`);
  }
  console.log("BACKFILL AUTH DONE — mật khẩu mặc định: 123456");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
