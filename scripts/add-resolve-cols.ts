/** Thêm cột ambiguous/candidate_ids vào item_people. npx tsx scripts/add-resolve-cols.ts */
import "./_env";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

async function main() {
  await db.execute(
    sql`ALTER TABLE item_people ADD COLUMN IF NOT EXISTS ambiguous boolean NOT NULL DEFAULT false`,
  );
  await db.execute(
    sql`ALTER TABLE item_people ADD COLUMN IF NOT EXISTS candidate_ids jsonb NOT NULL DEFAULT '[]'::jsonb`,
  );
  await db.execute(
    sql`ALTER TABLE item_people ADD COLUMN IF NOT EXISTS external boolean NOT NULL DEFAULT false`,
  );
  console.log("Đã thêm cột ambiguous + candidate_ids + external vào item_people.");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
