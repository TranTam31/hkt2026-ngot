/**
 * Bỏ bảng email_message (không còn lưu mail thô nữa).
 * An toàn: chỉ drop nếu tồn tại; không đụng bảng khác.
 *   npx tsx scripts/drop-email-message.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

async function main() {
  await db.execute(sql`DROP TABLE IF EXISTS email_message CASCADE;`);
  console.log("DROP email_message OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("drop lỗi:", e);
  process.exit(1);
});
