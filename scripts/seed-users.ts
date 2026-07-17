/**
 * Seed nhanh vài user + team để test trang /capture.
 * (Đây KHÔNG phải seed full Phase 6 — chỉ tạo roster để test.)
 *   npx tsx scripts/seed-users.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { users, teams, knowledgeItem, itemPeople, itemLinks } from "@/lib/db/schema";

async function main() {
  // Dọn sạch data test cũ (an toàn — đây là môi trường dev).
  await db.delete(itemLinks);
  await db.delete(itemPeople);
  await db.delete(knowledgeItem);
  await db.delete(users);
  await db.delete(teams);
  console.log("Đã dọn data cũ.");

  const [eng, design] = await db
    .insert(teams)
    .values([{ name: "Engineering" }, { name: "Design" }])
    .returning();

  await db.insert(users).values([
    { name: "Alice Nguyen", aliases: ["Alice", "chị Alice"], teamId: eng.id },
    { name: "Bob Tran", aliases: ["Bob"], teamId: eng.id },
    { name: "Carol Le", aliases: ["Carol"], teamId: design.id },
    // Một người đã rời tổ chức (để demo "đã rời"):
    { name: "David Pham", aliases: ["David", "Dave"], teamId: eng.id, active: false },
  ]);

  const all = await db.select({ id: users.id, name: users.name }).from(users);
  console.log("Users hiện có:");
  for (const u of all) console.log(` - ${u.name} (${u.id})`);
  console.log("SEED USERS OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("❌ seed-users lỗi:", e);
  process.exit(1);
});
