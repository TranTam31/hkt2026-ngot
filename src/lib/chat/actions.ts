"use server";

import { getCurrentUser } from "@/lib/auth/session";
import {
  createConversation,
  addMessage,
  getMessages,
  getConversation,
  deleteConversation,
  renameConversation,
} from "@/lib/db/chat";
import { answer, type ChatTurn } from "@/lib/rag/answer";
import { revalidatePath } from "next/cache";

export type SendResult = {
  ok: boolean;
  conversationId?: string;
  answer?: string;
  sources?: unknown[];
  found?: boolean;
  error?: string;
};

/**
 * Gửi 1 câu hỏi trong hội thoại.
 * - Nếu chưa có conversationId → tạo mới (title = câu hỏi đầu).
 * - Lấy lịch sử → chạy RAG đa lượt → lưu cả câu hỏi + câu trả lời.
 */
export async function sendMessageAction(params: {
  conversationId: string | null;
  question: string;
}): Promise<SendResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Chưa đăng nhập." };

  const question = params.question.trim();
  if (!question) return { ok: false, error: "Câu hỏi trống." };

  try {
    // Xác định / tạo hội thoại.
    let convId = params.conversationId;
    let history: ChatTurn[] = [];

    if (convId) {
      const conv = await getConversation(convId, user.id);
      if (!conv) return { ok: false, error: "Hội thoại không tồn tại." };
      const prev = await getMessages(convId);
      history = prev.map((m) => ({ role: m.role, content: m.content }));
    } else {
      convId = await createConversation(user.id, question);
    }

    // Lưu câu hỏi của user trước.
    await addMessage({ conversationId: convId, role: "user", content: question });

    // Chạy RAG đa lượt (history KHÔNG gồm câu vừa hỏi).
    const result = await answer(question, history);

    // Lưu câu trả lời + snapshot nguồn.
    await addMessage({
      conversationId: convId,
      role: "assistant",
      content: result.answer,
      sources: result.found ? result.sources : [],
    });

    revalidatePath("/ask");
    return {
      ok: true,
      conversationId: convId,
      answer: result.answer,
      sources: result.found ? result.sources : [],
      found: result.found,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định";
    const isRate = /429|quota|rate/i.test(msg);
    return {
      ok: false,
      error: isRate
        ? "Hệ thống đang bận (Gemini rate limit). Vui lòng đợi ~30 giây rồi thử lại."
        : msg,
    };
  }
}

/** Xóa 1 hội thoại của user hiện tại. */
export async function deleteConversationAction(id: string): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  await deleteConversation(id, user.id);
  revalidatePath("/ask");
}

/** Đổi tên hội thoại của user hiện tại. */
export async function renameConversationAction(
  id: string,
  title: string,
): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  await renameConversation(id, user.id, title);
  revalidatePath("/ask");
}
