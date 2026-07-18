import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import {
  listConversations,
  getConversation,
  getMessages,
} from "@/lib/db/chat";
import { ChatUI, type UIMessage } from "./chat-ui";

export const dynamic = "force-dynamic";

export default async function AskPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { c } = await searchParams;
  const conversations = await listConversations(user.id);

  let activeId: string | null = null;
  let messages: UIMessage[] = [];

  if (c) {
    const conv = await getConversation(c, user.id);
    if (conv) {
      activeId = conv.id;
      const rows = await getMessages(conv.id);
      messages = rows.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        sources: (m.sources as any[]) ?? [],
        createdAt: m.createdAt,
      }));
    }
  }

  return (
    <ChatUI
      conversations={conversations}
      activeId={activeId}
      initialMessages={messages}
    />
  );
}
