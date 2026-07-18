/**
 * Gỡ triệt để các cột phục vụ entity-resolution khỏi item_people.
 * (Tính năng resolve đã bỏ trên main — lưu ở nhánh resolve-name.)
 *   npx tsx scripts/drop-resolve-cols.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

async function main() {
  await db.execute(sql`ALTER TABLE item_people DROP COLUMN IF EXISTS resolved`);
  await db.execute(sql`ALTER TABLE item_people DROP COLUMN IF EXISTS ambiguous`);
  await db.execute(sql`ALTER TABLE item_people DROP COLUMN IF EXISTS candidate_ids`);
  await db.execute(sql`ALTER TABLE item_people DROP COLUMN IF EXISTS external`);
  console.log("Đã drop các cột resolved/ambiguous/candidate_ids/external khỏi item_people.");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
