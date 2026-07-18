/** Thêm cột username/password vào users (không truncate). npx tsx scripts/add-auth-cols.ts */
import "./_env";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

async function main() {
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS username text`);
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS password text`);
  await db.execute(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users(username)`,
  );
  console.log("Đã thêm cột username/password + unique index.");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
