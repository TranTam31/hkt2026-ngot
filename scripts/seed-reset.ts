/**
 * Xóa TOÀN BỘ data seed (items, links, people, users, teams).
 * KHÔNG seed lại — chỉ dọn sạch. Dùng khi muốn về DB trống.
 *   npm run seed:reset
 */
import "./_env";
import { db } from "@/lib/db";
import {
  itemLinks,
  itemPeople,
  knowledgeItem,
  conversations,
  users,
  teams,
} from "@/lib/db/schema";

async function main() {
  // Thứ tự xóa theo FK: links/people → items → conversations(+messages cascade) → users → teams.
  await db.delete(itemLinks);
  await db.delete(itemPeople);
  await db.delete(knowledgeItem);
  await db.delete(conversations);
  await db.delete(users);
  await db.delete(teams);
  console.log("Đã xóa sạch data seed (items, links, people, users, teams).");
  process.exit(0);
}

main().catch((e) => {
  console.error("❌ seed:reset lỗi:", e);
  process.exit(1);
});
