/**
 * Verify DB kết nối + CRUD cơ bản.
 * Chạy SAU khi đã db:setup và db:push.
 *   npx tsx scripts/db-check.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { teams } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

async function main() {
  // Insert
  const [team] = await db
    .insert(teams)
    .values({ name: "__db_check_temp__" })
    .returning();
  console.log("insert ok:", team.id);

  // Select
  const rows = await db.select().from(teams).where(eq(teams.id, team.id));
  if (rows.length !== 1) throw new Error("select không trả đúng 1 row");
  console.log("select ok:", rows[0].name);

  // Delete (dọn dẹp)
  await db.delete(teams).where(eq(teams.id, team.id));
  console.log("delete ok");

  console.log("DB OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("❌ db-check lỗi:", e);
  process.exit(1);
});
