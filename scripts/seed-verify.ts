/** Kiểm tra nhanh data sau seed. npx tsx scripts/seed-verify.ts */
import "./_env";
import { db } from "@/lib/db";
import { knowledgeItem, itemPeople, users } from "@/lib/db/schema";
import { sql, eq } from "drizzle-orm";

async function main() {
  const counts = await db
    .select({ type: knowledgeItem.type, n: sql<number>`count(*)::int` })
    .from(knowledgeItem)
    .groupBy(knowledgeItem.type);
  console.log("Đếm theo type:", counts);

  const range = await db
    .select({
      min: sql<string>`min(created_at)`,
      max: sql<string>`max(created_at)`,
    })
    .from(knowledgeItem);
  console.log("Khoảng thời gian:", range[0]);

  // Nguồn (platform/context) đã lưu chưa
  const sources = await db
    .select({ src: knowledgeItem.sourceLink, n: sql<number>`count(*)::int` })
    .from(knowledgeItem)
    .groupBy(knowledgeItem.sourceLink);
  console.log("Nguồn (platform — context):");
  for (const s of sources) console.log(`  ${s.src ?? "(none)"}: ${s.n}`);

  const matched = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(itemPeople)
    .where(sql`${itemPeople.userId} is not null`);
  const unmatched = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(itemPeople)
    .where(sql`${itemPeople.userId} is null`);
  console.log(`item_people matched=${matched[0].n} unmatched=${unmatched[0].n}`);

  const inactive = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.active, false));
  console.log("User đã rời:", inactive.map((u) => u.name));

  console.log("VERIFY OK");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
