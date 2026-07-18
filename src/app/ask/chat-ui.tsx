"use client";

import { useState, useRef, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  sendMessageAction,
  deleteConversationAction,
  renameConversationAction,
} from "@/lib/chat/actions";
import { ChatBody, ChatComposer } from "./chat-parts";

export type UISource = {
  id: string;
  type: string;
  title: string;
  sourceText: string;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
};

export type UIMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: UISource[];
};

export type UIConversation = {
  id: string;
  title: string;
  updatedAt: string;
};

export function ChatUI(props: {
  conversations: UIConversation[];
  activeId: string | null;
  initialMessages: UIMessage[];
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<UIMessage[]>(props.initialMessages);
  const [input, setInput] = useState("");
  const [planMode, setPlanMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const scrollElRef = useRef<HTMLDivElement | null>(null);
  const setScrollEl = (el: HTMLDivElement | null) => {
    scrollElRef.current = el;
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  // Đồng bộ khi ĐỔI hội thoại (server truyền initialMessages mới).
  // Chỉ reset khi activeId thực sự thay đổi → tránh cascading render.
  const lastActiveRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (lastActiveRef.current !== props.activeId) {
      lastActiveRef.current = props.activeId;
      setMessages(props.initialMessages);
      setError(null);
    }
  }, [props.activeId, props.initialMessages]);

  // Auto-scroll xuống cuối khi có message mới.
  useEffect(() => {
    const el = scrollElRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight });
  }, [messages, loading]);

  async function send(q?: string) {
    const question = (q ?? input).trim();
    if (!question || loading) return;
    // Toggle plan HOẶC gõ "/plan" đầu câu đều kích hoạt chế độ rà tác động.
    const usePlan = planMode || /^\/plan\b/i.test(question);
    setInput("");
    setError(null);
    setLoading(true);

    // Optimistic: hiện ngay câu hỏi của user.
    const tempId = `tmp-${Date.now()}`;
    setMessages((m) => [
      ...m,
      { id: tempId, role: "user", content: question, sources: [] },
    ]);

    const res = await sendMessageAction({
      conversationId: props.activeId,
      question,
      plan: usePlan,
    });

    setLoading(false);

    if (!res.ok) {
      setError(res.error ?? "Lỗi");
      // gỡ câu hỏi optimistic nếu lỗi
      setMessages((m) => m.filter((x) => x.id !== tempId));
      setInput(question);
      return;
    }

    setMessages((m) => [
      ...m,
      {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.answer ?? "",
        sources: (res.sources as UISource[]) ?? [],
      },
    ]);

    // Hội thoại mới → điều hướng để sidebar + URL cập nhật.
    if (!props.activeId && res.conversationId) {
      startTransition(() => router.push(`/ask?c=${res.conversationId}`));
    } else {
      startTransition(() => router.refresh());
    }
  }

  function newChat() {
    setMessages([]);
    setError(null);
    setInput("");
    startTransition(() => router.push("/ask"));
  }

  async function del(id: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    await deleteConversationAction(id);
    if (id === props.activeId) newChat();
    else startTransition(() => router.refresh());
  }

  function startRename(id: string, current: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(id);
    setEditTitle(current);
  }

  async function commitRename(id: string) {
    const title = editTitle.trim();
    setEditingId(null);
    if (title) {
      await renameConversationAction(id, title);
      startTransition(() => router.refresh());
    }
  }

  return (
    <div className="mx-auto flex h-full max-w-6xl gap-0">
      {/* Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r md:flex">
        <div className="p-3">
          <Button onClick={newChat} className="w-full" variant="outline">
            + Hội thoại mới
          </Button>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-4">
          {props.conversations.length === 0 && (
            <p className="px-2 py-4 text-xs text-muted-foreground">
              Chưa có hội thoại nào.
            </p>
          )}
          {props.conversations.map((c) =>
            editingId === c.id ? (
              <input
                key={c.id}
                autoFocus
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                onBlur={() => commitRename(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename(c.id);
                  if (e.key === "Escape") setEditingId(null);
                }}
                className="w-full rounded-md border px-2 py-2 text-sm"
              />
            ) : (
              <button
                key={c.id}
                onClick={() => router.push(`/ask?c=${c.id}`)}
                className={`group flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-sm hover:bg-muted ${
                  c.id === props.activeId ? "bg-muted font-medium" : ""
                }`}
              >
                <span className="truncate">{c.title}</span>
                <span className="ml-2 hidden shrink-0 gap-2 group-hover:flex">
                  <span
                    onClick={(e) => startRename(c.id, c.title, e)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Sửa
                  </span>
                  <span
                    onClick={(e) => del(c.id, e)}
                    className="text-xs text-muted-foreground hover:text-red-600"
                  >
                    Xóa
                  </span>
                </span>
              </button>
            ),
          )}
        </div>
      </aside>

      {/* Khung chat */}
      <section className="flex flex-1 flex-col min-h-0">
        <ChatBody
          messages={messages}
          loading={loading}
          error={error}
          onScrollMount={setScrollEl}
          onSuggest={send}
        />
        <ChatComposer
          input={input}
          setInput={setInput}
          loading={loading}
          onSend={() => send()}
          planMode={planMode}
          setPlanMode={setPlanMode}
        />
      </section>
    </div>
  );
}
