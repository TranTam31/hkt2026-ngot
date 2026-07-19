import { getCurrentUser } from "@/lib/auth/session";
import {
  createConversation,
  addMessage,
  getMessages,
  getConversation,
} from "@/lib/db/chat";
import { answerStream, type ChatTurn } from "@/lib/rag/answer";
import { reviewPlanAsChat } from "@/lib/work-intent/review-as-chat";
import { buildSummaryAsChat } from "@/lib/surface/summary-as-chat";

export const runtime = "nodejs";
export const maxDuration = 120;

const PLAN_PREFIX = /^\/plan\b\s*/i;
const SUMMARY_PREFIX = /^\/summary\b\s*(\d+)?\s*/i;
const STOPPED_MARK = "\n\n_(đã dừng)_";

// Mỗi sự kiện SSE: 1 dòng JSON có prefix "data: ".
function sse(event: Record<string, unknown>): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response(JSON.stringify({ error: "Chưa đăng nhập." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: { conversationId?: string | null; question?: string; plan?: boolean };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Body không hợp lệ." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const question = (body.question ?? "").trim();
  if (!question) {
    return new Response(JSON.stringify({ error: "Câu hỏi trống." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const planMode = Boolean(body.plan) || PLAN_PREFIX.test(question);
  const proposal = question.replace(PLAN_PREFIX, "").trim();
  const summaryMatch = SUMMARY_PREFIX.exec(question);
  const summaryMode = Boolean(summaryMatch);
  const summaryDays = summaryMatch?.[1] ? parseInt(summaryMatch[1], 10) : 7;

  const encoder = new TextEncoder();
  const abort = req.signal;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: Record<string, unknown>) =>
        controller.enqueue(encoder.encode(sse(e)));

      let convId = body.conversationId ?? null;
      let acc = "";
      let stopped = false;

      try {
        // Xác định / tạo hội thoại + lấy lịch sử.
        let history: ChatTurn[] = [];
        if (convId) {
          const conv = await getConversation(convId, user.id);
          if (!conv) {
            send({ type: "error", error: "Hội thoại không tồn tại." });
            controller.close();
            return;
          }
          const prev = await getMessages(convId);
          history = prev.map((m) => ({ role: m.role, content: m.content }));
        } else {
          convId = await createConversation(user.id, question);
        }

        // Lưu câu hỏi user trước (giữ nguyên prefix /plan nếu có).
        await addMessage({ conversationId: convId, role: "user", content: question });

        // Báo client biết conversationId (để điều hướng nếu là hội thoại mới).
        send({ type: "meta", conversationId: convId, plan: planMode, summary: summaryMode });

        let sources: unknown[] = [];

        if (summaryMode) {
          // /summary không stream token gốc (rời rạc dững liệu thuần, không LLM)
          // → "gõ" dần markdown giống /plan để trải nghiệm nhất quán.
          const result = await buildSummaryAsChat(summaryDays);
          sources = result.sources;
          for (const piece of chunkText(result.answer)) {
            if (abort.aborted) {
              stopped = true;
              break;
            }
            acc += piece;
            send({ type: "delta", text: piece });
            await sleep(8);
          }
        } else if (planMode) {
          // Plan review không stream token gốc → chạy xong rồi "gõ" dần markdown.
          const result = await reviewPlanAsChat(proposal || question, user);
          sources = result.sources;
          for (const piece of chunkText(result.answer)) {
            if (abort.aborted) {
              stopped = true;
              break;
            }
            acc += piece;
            send({ type: "delta", text: piece });
            await sleep(12);
          }
        } else {
          for await (const ev of answerStream(question, history, user)) {
            if (abort.aborted) {
              stopped = true;
              break;
            }
            if (ev.type === "delta") {
              acc += ev.text;
              send({ type: "delta", text: ev.text });
            } else if (ev.type === "done") {
              sources = ev.result.found ? ev.result.sources : [];
            }
          }
        }

        // Lưu câu trả lời (kể cả phần dở khi bị dừng giữa chừng).
        const finalContent = stopped ? acc + STOPPED_MARK : acc;
        await addMessage({
          conversationId: convId,
          role: "assistant",
          content: finalContent,
          sources: stopped ? [] : sources,
        });

        send({
          type: "done",
          conversationId: convId,
          content: finalContent,
          sources: stopped ? [] : sources,
          stopped,
        });
        controller.close();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Lỗi không xác định";
        const isRate = /429|quota|rate/i.test(msg);
        // Nếu đã stream được một phần, lưu lại phần đó để không mất.
        if (convId && acc.trim()) {
          try {
            await addMessage({
              conversationId: convId,
              role: "assistant",
              content: acc + "\n\n_(gián đoạn do lỗi)_",
              sources: [],
            });
          } catch {
            // bỏ qua lỗi lưu — vẫn báo lỗi cho client.
          }
        }
        send({
          type: "error",
          error: isRate
            ? "Hệ thống đang bận (Gemini rate limit). Vui lòng đợi ~30 giây rồi thử lại."
            : msg,
        });
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Chia markdown thành các mẩu nhỏ để tạo hiệu ứng gõ chữ cho plan mode.
function chunkText(text: string): string[] {
  const words = text.split(/(\s+)/);
  const out: string[] = [];
  let buf = "";
  for (const w of words) {
    buf += w;
    if (buf.length >= 6) {
      out.push(buf);
      buf = "";
    }
  }
  if (buf) out.push(buf);
  return out;
}
