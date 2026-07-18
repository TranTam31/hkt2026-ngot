/**
 * Verify context-aware capture: seed item cũ → analyze text mâu thuẫn/trùng →
 * kiểm tra verdict + commit tạo item_links + đánh dấu superseded.
 *   npx tsx scripts/reconcile-check.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { knowledgeItem, itemLinks } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { persistItems } from "@/lib/extraction/persist";
import { analyze, commit } from "@/lib/extraction/pipeline";
import { extract } from "@/lib/extraction/extract";

async function main() {
  // Dọn item cũ để test sạch.
  await db.delete(itemLinks);
  await db.delete(knowledgeItem);

  // 1) Seed 1 quyết định cũ: dùng vendor A.
  console.log("→ Seed quyết định cũ (vendor A)...");
  const old = await extract(
    "Alice: Chốt dùng vendor A cho hosting nhé, rẻ hơn vendor B và team đã test ổn.",
  );
  await persistItems(old);

  // 2) Analyze text MÂU THUẪN: chuyển sang vendor B.
  console.log("→ Analyze text mâu thuẫn (chuyển sang vendor B)...");
  const rec = await analyze(
    "Bob: Team quyết định bỏ vendor A rồi, chuyển sang vendor B vì vendor A hay downtime quá.",
    null,
  );
  for (const r of rec) {
    console.log(`  [${r.verdict}] ${r.item.title} — ${r.rationale}`);
  }

  const supersede = rec.find((r) => r.verdict === "supersedes");
  if (!supersede) {
    console.warn("⚠️ Không có verdict 'supersedes' — model có thể phân loại khác.");
  }

  // 3) Commit các item.
  console.log("→ Commit...");
  const saved = await commit(
    rec.map((r) => ({
      item: r.item,
      embedding: r.embedding,
      verdict: r.verdict,
      targetId: r.targetId,
    })),
  );
  console.log(saved);

  // 4) Kiểm tra item_links + superseded flag.
  const links = await db.select().from(itemLinks);
  console.log(`→ item_links: ${links.length}`, links.map((l) => l.relation));

  const superseded = await db
    .select({ id: knowledgeItem.id, title: knowledgeItem.title, attrs: knowledgeItem.attributes })
    .from(knowledgeItem)
    .where(eq(knowledgeItem.type, "decision"));
  for (const s of superseded) {
    const flag = (s.attrs as Record<string, unknown>)?.superseded;
    console.log(`  decision "${s.title}" superseded=${flag ?? false}`);
  }

  console.log("RECONCILE CHECK DONE");
  process.exit(0);
}

main().catch((e) => {
  console.error("❌ reconcile-check lỗi:", e);
  process.exit(1);
});
