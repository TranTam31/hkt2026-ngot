/**
 * Verify pipeline extraction: raw text → extract() → persist() → DB.
 * Tạo user thật (UUID) làm roster để test cả entity resolution.
 *   npx tsx scripts/extract-check.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { extract } from "@/lib/extraction/extract";
import { persistItems } from "@/lib/extraction/persist";
import type { RosterEntry } from "@/lib/extraction/prompt";

const SAMPLE = `
Alice: Mình chốt dùng vendor A cho hosting nhé, rẻ hơn vendor B tầm 30% và team đã test ổn.
Bob: Ok. Nhưng landing page đang kẹt, phải chờ team Design duyệt banner mới đẩy được, 2 tuần rồi chưa xong.
Alice: Để mình ping design. Bob lo phần deploy nhé.
Carol: à mình cũng đang làm cái banner đó, không biết là trùng với design luôn 😅
`;

async function main() {
  // Tạo user tạm (UUID thật) để làm roster.
  const created = await db
    .insert(users)
    .values([
      { name: "Alice Nguyen __check__", aliases: ["Alice"] },
      { name: "Bob Tran __check__", aliases: ["Bob"] },
    ])
    .returning({ id: users.id, name: users.name });

  const roster: RosterEntry[] = [
    { id: created[0].id, name: "Alice Nguyen", aliases: ["Alice"], team: "Eng" },
    { id: created[1].id, name: "Bob Tran", aliases: ["Bob"], team: "Eng" },
  ];

  console.log("→ Extracting...");
  const items = await extract(SAMPLE, roster);
  console.log(JSON.stringify(items, null, 2));

  if (items.length === 0) throw new Error("Không bóc được item nào.");
  for (const it of items) {
    if (!it.source_span) throw new Error(`Item "${it.title}" thiếu source_span`);
  }

  console.log("→ Persisting (tạo embedding + ghi DB)...");
  const saved = await persistItems(items, { authoredBy: created[0].id });
  console.log(saved);
  console.log(
    "(user + item test để lại trong DB để bạn xem Table Editor; seed thật sẽ reset sau)",
  );

  console.log("EXTRACT OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("❌ extract-check lỗi:", e);
  process.exit(1);
});
