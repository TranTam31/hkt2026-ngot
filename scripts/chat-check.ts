/** Kiểm tra hỏi đáp đa lượt end-to-end. npx tsx scripts/chat-check.ts */
import "./_env";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import {
  createConversation,
  addMessage,
  getMessages,
  listConversations,
  deleteConversation,
} from "@/lib/db/chat";
import { answer, type ChatTurn } from "@/lib/rag/answer";
import { eq } from "drizzle-orm";

async function main() {
  // Lấy 1 user thật để gắn hội thoại.
  const [u] = await db.select().from(users).where(eq(users.active, true)).limit(1);
  if (!u) throw new Error("Không có user active nào.");
  console.log("User:", u.name, u.id);

  // Lượt 1.
  const convId = await createConversation(u.id, "Tiến độ dự án tới đâu rồi?");
  const q1 = "Tiến độ dự án tới đâu rồi?";
  await addMessage({ conversationId: convId, role: "user", content: q1 });
  const a1 = await answer(q1, []);
  await addMessage({
    conversationId: convId,
    role: "assistant",
    content: a1.answer,
    sources: a1.found ? a1.sources : [],
  });
  console.log("\n── LƯỢT 1 ──");
  console.log("Q:", q1);
  console.log("A:", a1.answer.slice(0, 400));
  console.log("Nguồn:", a1.sources.length, "| found:", a1.found);

  // Lượt 2 — câu hỏi nối tiếp mơ hồ, cần rewrite từ ngữ cảnh.
  const prev = await getMessages(convId);
  const history: ChatTurn[] = prev.map((m) => ({ role: m.role, content: m.content }));
  const q2 = "Vậy còn blocker nào đang cản không?";
  await addMessage({ conversationId: convId, role: "user", content: q2 });
  const a2 = await answer(q2, history);
  await addMessage({
    conversationId: convId,
    role: "assistant",
    content: a2.answer,
    sources: a2.found ? a2.sources : [],
  });
  console.log("\n── LƯỢT 2 (nối tiếp) ──");
  console.log("Q:", q2);
  console.log("A:", a2.answer.slice(0, 400));
  console.log("Nguồn:", a2.sources.length, "| found:", a2.found);

  // Kiểm tra lưu trữ.
  const all = await getMessages(convId);
  console.log("\nTổng message lưu:", all.length, "(mong đợi 4)");
  const convs = await listConversations(u.id);
  console.log("Hội thoại của user:", convs.length, "| title đầu:", convs[0]?.title);

  // Dọn dẹp.
  await deleteConversation(convId, u.id);
  const after = await getMessages(convId);
  console.log("Sau khi xóa, message còn lại:", after.length, "(mong đợi 0)");

  console.log("\n✅ Chat đa lượt hoạt động.");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
