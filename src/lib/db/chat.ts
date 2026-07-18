import { db } from "./index";
import { conversations, messages } from "./schema";
import { eq, desc, asc, and } from "drizzle-orm";

export type ConversationRow = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type MessageRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: unknown[];
  createdAt: string;
};

/** Danh sách hội thoại của 1 user, mới cập nhật lên đầu. */
export async function listConversations(
  userId: string,
): Promise<ConversationRow[]> {
  const rows = await db
    .select({
      id: conversations.id,
      title: conversations.title,
      createdAt: conversations.createdAt,
      updatedAt: conversations.updatedAt,
    })
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    createdAt: String(r.createdAt),
    updatedAt: String(r.updatedAt),
  }));
}

/** Lấy 1 hội thoại (kiểm tra thuộc về user) + trả metadata. */
export async function getConversation(
  id: string,
  userId: string,
): Promise<ConversationRow | null> {
  const rows = await db
    .select({
      id: conversations.id,
      title: conversations.title,
      createdAt: conversations.createdAt,
      updatedAt: conversations.updatedAt,
    })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    createdAt: String(r.createdAt),
    updatedAt: String(r.updatedAt),
  };
}

/** Tất cả message của 1 hội thoại, theo thứ tự thời gian. */
export async function getMessages(
  conversationId: string,
): Promise<MessageRow[]> {
  const rows = await db
    .select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      sources: messages.sources,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.createdAt));
  return rows.map((r) => ({
    id: r.id,
    role: r.role as "user" | "assistant",
    content: r.content,
    sources: (r.sources as unknown[]) ?? [],
    createdAt: String(r.createdAt),
  }));
}

/** Tạo hội thoại mới với title (rút gọn từ câu hỏi đầu). */
export async function createConversation(
  userId: string,
  title: string,
): Promise<string> {
  const clean = title.trim().slice(0, 80) || "Hội thoại mới";
  const [row] = await db
    .insert(conversations)
    .values({ userId, title: clean })
    .returning({ id: conversations.id });
  return row.id;
}

/** Thêm 1 message; đồng thời chạm updatedAt của hội thoại. */
export async function addMessage(params: {
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  sources?: unknown[];
}): Promise<string> {
  const [row] = await db
    .insert(messages)
    .values({
      conversationId: params.conversationId,
      role: params.role,
      content: params.content,
      sources: params.sources ?? [],
    })
    .returning({ id: messages.id });
  await db
    .update(conversations)
    .set({ updatedAt: new Date() })
    .where(eq(conversations.id, params.conversationId));
  return row.id;
}

/** Đổi tên hội thoại. Kiểm tra quyền sở hữu. */
export async function renameConversation(
  id: string,
  userId: string,
  title: string,
): Promise<void> {
  const clean = title.trim().slice(0, 80);
  if (!clean) return;
  await db
    .update(conversations)
    .set({ title: clean })
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
}

/** Xóa 1 hội thoại (cascade xóa messages). Kiểm tra quyền sở hữu. */
export async function deleteConversation(
  id: string,
  userId: string,
): Promise<void> {
  await db
    .delete(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
}
