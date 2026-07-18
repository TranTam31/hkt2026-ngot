"use client";

import { useState, useRef, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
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
  createdAt?: string;
  streaming?: boolean;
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
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [lastQuestion, setLastQuestion] = useState<{ q: string; plan: boolean } | null>(null);
  const [navPending, startTransition] = useTransition();
  const abortRef = useRef<AbortController | null>(null);

  const scrollElRef = useRef<HTMLDivElement | null>(null);
  const setScrollEl = (el: HTMLDivElement | null) => {
    scrollElRef.current = el;
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  // Đồng bộ khi ĐỔI hội thoại (server truyền initialMessages mới). Khi đã có dữ
  // liệu mới → tắt cờ "switching" (đã load xong khung chi tiết).
  const lastActiveRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (lastActiveRef.current !== props.activeId) {
      lastActiveRef.current = props.activeId;
      setMessages(props.initialMessages);
      setError(null);
      setSwitching(false);
    }
  }, [props.activeId, props.initialMessages]);

  // Auto-scroll xuống cuối khi có nội dung mới / đang stream.
  useEffect(() => {
    const el = scrollElRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight });
  }, [messages, loading, streaming]);

  async function send(q?: string, forcePlan?: boolean) {
    const question = (q ?? input).trim();
    if (!question || loading || streaming) return;
    const usePlan = forcePlan ?? (planMode || /^\/plan\b/i.test(question));

    setInput("");
    setError(null);
    setLoading(true);
    setLastQuestion({ q: question, plan: usePlan });

    const now = new Date().toISOString();
    const userTempId = `u-${Date.now()}`;
    const aTempId = `a-${Date.now()}`;
    // Hiện ngay câu hỏi user (optimistic).
    setMessages((m) => [
      ...m,
      { id: userTempId, role: "user", content: question, sources: [], createdAt: now },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: props.activeId,
          question,
          plan: usePlan,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        let msg = "Lỗi máy chủ.";
        try {
          const data = await res.json();
          msg = data.error ?? msg;
        } catch {}
        throw new Error(msg);
      }

      // Bắt đầu có phản hồi → chuyển từ "loading" sang "streaming" (bong bóng rỗng).
      setLoading(false);
      setStreaming(true);
      let assistantAdded = false;
      let newConvId: string | null = null;
      let finalSources: UISource[] = [];
      let acc = "";

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // Tách theo ranh giới sự kiện SSE ("\n\n").
        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const raw = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 2);
          if (!raw.startsWith("data:")) continue;
          const ev = JSON.parse(raw.slice(5).trim());

          if (ev.type === "meta") {
            newConvId = ev.conversationId ?? null;
          } else if (ev.type === "delta") {
            acc += ev.text;
            if (!assistantAdded) {
              assistantAdded = true;
              setMessages((m) => [
                ...m,
                {
                  id: aTempId,
                  role: "assistant",
                  content: acc,
                  sources: [],
                  createdAt: new Date().toISOString(),
                  streaming: true,
                },
              ]);
            } else {
              setMessages((m) =>
                m.map((x) => (x.id === aTempId ? { ...x, content: acc } : x)),
              );
            }
          } else if (ev.type === "done") {
            finalSources = (ev.sources as UISource[]) ?? [];
            setMessages((m) =>
              m.map((x) =>
                x.id === aTempId
                  ? { ...x, content: ev.content ?? acc, sources: finalSources, streaming: false }
                  : x,
              ),
            );
          } else if (ev.type === "error") {
            throw new Error(ev.error ?? "Lỗi khi tạo câu trả lời.");
          }
        }
      }

      setStreaming(false);
      abortRef.current = null;

      // Hội thoại mới → điều hướng để sidebar + URL cập nhật.
      if (!props.activeId && newConvId) {
        startTransition(() => router.push(`/ask?c=${newConvId}`));
      } else {
        startTransition(() => router.refresh());
      }
    } catch (e) {
      abortRef.current = null;
      setLoading(false);
      setStreaming(false);
      // Người dùng chủ động Stop → không coi là lỗi.
      if (e instanceof DOMException && e.name === "AbortError") {
        setMessages((m) =>
          m.map((x) => (x.streaming ? { ...x, streaming: false } : x)),
        );
        // Reload để lấy bản đã lưu (kèm phần dở) từ server.
        startTransition(() => router.refresh());
        return;
      }
      setError(e instanceof Error ? e.message : "Lỗi không xác định.");
      // Gỡ bong bóng assistant rỗng nếu có; giữ lại câu hỏi để retry.
      setMessages((m) => m.filter((x) => !(x.role === "assistant" && x.streaming)));
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  // Toggle Plan LIÊN KẾT 2 CHIỀU với ô text:
  // - Gõ text → nếu bắt đầu bằng "/plan" thì toggle tự bật, ngược lại tự tắt.
  const PLAN_RE = /^\/plan\b\s?/i;
  function handleInputChange(v: string) {
    setInput(v);
    setPlanMode(PLAN_RE.test(v));
  }
  // - Bật/tắt toggle → thêm/bỏ tiền tố "/plan " đầu câu (giữ nguyên nội dung).
  function handleTogglePlan(on: boolean) {
    setPlanMode(on);
    setInput((prev) => {
      const hasPrefix = PLAN_RE.test(prev);
      if (on) return hasPrefix ? prev : `/plan ${prev}`;
      return hasPrefix ? prev.replace(PLAN_RE, "") : prev;
    });
  }

  function retry() {
    if (!lastQuestion) return;
    setError(null);
    // Gỡ câu hỏi user vừa hỏi (sẽ được gửi lại), tránh trùng.
    setMessages((m) => {
      const copy = [...m];
      for (let i = copy.length - 1; i >= 0; i--) {
        if (copy[i].role === "user") {
          copy.splice(i, 1);
          break;
        }
      }
      return copy;
    });
    send(lastQuestion.q, lastQuestion.plan);
  }

  function newChat() {
    if (streaming) stop();
    setMessages([]);
    setError(null);
    setInput("");
    setSwitching(false);
    startTransition(() => router.push("/ask"));
  }

  // Chuyển sang xem 1 hội thoại khác → hiện loading ở khung chi tiết trong lúc tải.
  function switchTo(id: string) {
    if (id === props.activeId || streaming) return;
    setSwitching(true);
    startTransition(() => router.push(`/ask?c=${id}`));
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
                onClick={() => switchTo(c.id)}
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
          streaming={streaming}
          switching={switching}
          navPending={navPending}
          error={error}
          onScrollMount={setScrollEl}
          onSuggest={(q) => send(q)}
          onRetry={retry}
        />
        <ChatComposer
          input={input}
          setInput={handleInputChange}
          busy={loading || streaming}
          canStop={streaming}
          onSend={() => send()}
          onStop={stop}
          planMode={planMode}
          setPlanMode={handleTogglePlan}
        />
      </section>
    </div>
  );
}
