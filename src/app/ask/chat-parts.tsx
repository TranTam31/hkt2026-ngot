"use client";

import * as React from "react";
import Markdown from "react-markdown";
import { FileText, ArrowUp, Square, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UIMessage, UISource } from "./chat-ui";

const SUGGESTED = [
  "Tiến độ dự án tới đâu rồi?",
  "Có blocker nào đang tồn tại không?",
  "/summary",
];

// Placeholder KHÔNG phải link (tránh react-markdown tạo <a href> gây navigation):
// [Nguồn N] → ‹‹N›› — token hiếm gặp, sau đó tách thủ công thành pill.
// HỖ trợ cả dạng GỘP: [Nguồn 3, Nguồn 4] hoặc [Nguồn 3, 4] → nhiều token liền nhau.
function markCitations(text: string): string {
  // Bắt nguyên khối [ ... Nguồn ... ] rồi rút mọi số bên trong.
  return text.replace(/\[\s*Nguồn[^\]]*\]/gi, (block) => {
    const nums = block.match(/\d+/g);
    if (!nums) return block;
    return nums.map((n) => `‹‹${n}››`).join("");
  });
}

// Thành phần text có thể chứa token ‹‹N›› → render xen kẽ text + pill.
function renderWithPills(
  text: string,
  sources: UISource[],
): React.ReactNode[] {
  const parts = text.split(/(‹‹\d+››)/g);
  return parts.map((part, i) => {
    const m = /^‹‹(\d+)››$/.exec(part);
    if (m) {
      const idx = parseInt(m[1], 10) - 1;
      const src = sources[idx];
      if (src) return <CitationPill key={i} source={src} />;
      return null; // nguồn không tồn tại → bỏ token
    }
    return part;
  });
}

// Render markdown gọn; mỗi [Nguồn N] thành pill (không số) → Dialog nguồn.
function MarkdownBody({
  children,
  sources,
}: {
  children: string;
  sources: UISource[];
}) {
  return (
    <div className="space-y-2 text-sm leading-relaxed [&_code]:rounded [&_code]:bg-black/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-0 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown
        components={{
          // Xen pill vào mọi text node (text nằm trong p, li, strong...).
          p: ({ children }) => <p>{childrenWithPills(children, sources)}</p>,
          li: ({ children }) => <li>{childrenWithPills(children, sources)}</li>,
        }}
      >
        {markCitations(children)}
      </Markdown>
    </div>
  );
}

// Duyệt children của một node, thay token ‹‹N›› trong các chuỗi bằng pill.
function childrenWithPills(
  children: React.ReactNode,
  sources: UISource[],
): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child === "string") return renderWithPills(child, sources);
    return child;
  });
}

// Pill trích dẫn (KHÔNG hiện số): bấm mở Dialog hiển đúng nguồn đó.
function CitationPill({ source }: { source: UISource }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          title={`Nguồn: ${source.title}`}
          className="mx-0.5 inline-flex h-[18px] w-[18px] items-center justify-center rounded-full bg-primary/15 align-text-bottom text-primary transition hover:bg-primary hover:text-primary-foreground"
        >
          <FileText className="h-2.5 w-2.5" />
          <span className="sr-only">Xem nguồn: {source.title}</span>
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nguồn trích dẫn</DialogTitle>
        </DialogHeader>
        <SourceCard s={source} />
      </DialogContent>
    </Dialog>
  );
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function SourceCard({ s }: { s: UISource }) {
  return (
    <div className="rounded-md border bg-background p-3 text-sm">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{s.type}</Badge>
        <span className="font-medium">{s.title}</span>
      </div>
      <p className="border-l-2 pl-3 text-xs italic text-muted-foreground">
        {s.sourceText}
      </p>
      <div className="mt-1 text-xs text-muted-foreground">
        {s.authorName ? (
          <>
            Đóng góp bởi <span className="font-medium">{s.authorName}</span>
            {s.authorActive === false && (
              <span className="ml-1 text-amber-700">(đã rời tổ chức)</span>
            )}
          </>
        ) : (
          "Người đóng góp: không rõ"
        )}
        {fmtDate(s.createdAt) && <span className="ml-2">· {fmtDate(s.createdAt)}</span>}
      </div>
    </div>
  );
}

// Thời gian dạng ngày + giờ: "18/07 14:30".
function fmtTimestamp(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm} ${hh}:${mi}`;
}

function Bubble({ m }: { m: UIMessage }) {
  const ts = fmtTimestamp(m.createdAt);
  if (m.role === "user") {
    return (
      <div className="flex flex-col items-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-sm text-primary-foreground whitespace-pre-wrap">
          {m.content}
        </div>
        {ts && <span className="mt-1 px-1 text-[11px] text-muted-foreground">{ts}</span>}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start">
      <div className="max-w-[85%]">
        <div className="rounded-2xl rounded-bl-sm bg-muted px-4 py-2">
          {m.content ? (
            <MarkdownBody sources={m.sources}>{m.content}</MarkdownBody>
          ) : (
            <TypingDots />
          )}
          {m.streaming && m.content && (
            <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-foreground/60 align-text-bottom" />
          )}
        </div>
      </div>
      {ts && !m.streaming && (
        <span className="mt-1 px-1 text-[11px] text-muted-foreground">{ts}</span>
      )}
    </div>
  );
}

function TypingDots() {
  return (
    <span className="flex items-center gap-1 py-1" aria-label="Đang trả lời">
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.3s]" />
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.15s]" />
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/60" />
    </span>
  );
}

export function ChatBody(props: {
  messages: UIMessage[];
  loading: boolean;
  streaming: boolean;
  switching: boolean;
  navPending: boolean;
  error: string | null;
  onScrollMount: (el: HTMLDivElement | null) => void;
  onSuggest: (q: string) => void;
  onRetry: () => void;
}) {
  const empty = props.messages.length === 0;
  const attach = props.onScrollMount;

  // Đang chuyển/mở một hội thoại khác → phủ loading lên CẢ khung chi tiết.
  if (props.switching || (empty && props.navPending)) {
    return (
      <div
        ref={(el) => attach(el)}
        className="flex-1 min-h-0 overflow-y-auto px-6 py-6"
      >
        <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
          <Loader2 className="h-7 w-7 animate-spin" />
          <span className="text-sm">Đang tải hội thoại…</span>
        </div>
      </div>
    );
  }

  return (
    <div ref={(el) => attach(el)} className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
      {empty ? (
        <div className="mx-auto mt-16 max-w-lg text-center">
          <h1 className="text-2xl font-bold tracking-tight">
            Hỏi bộ nhớ tổ chức
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Hỏi bằng tiếng Việt tự nhiên. Trả lời luôn kèm nguồn gốc, và nhớ ngữ
            cảnh qua nhiều lượt. Bật <span className="font-medium text-primary">Plan</span>{" "}
            (hoặc gõ <span className="font-medium text-primary">/plan</span>) để rà tác
            động một kế hoạch trước khi chốt, hoặc gõ{" "}
            <span className="font-medium text-primary">/summary</span> để nhận báo cáo
            tuần chuẩn hóa tự động.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            {SUGGESTED.map((s) => (
              <button
                key={s}
                onClick={() => props.onSuggest(s)}
                className="rounded-lg border px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-3xl space-y-6">
          {props.messages.map((m) => (
            <Bubble key={m.id} m={m} />
          ))}
          {props.loading && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm bg-muted px-4 py-3">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                <TypingDots />
              </div>
            </div>
          )}
          {props.error && (
            <div className="flex flex-wrap items-center gap-3 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
              <span className="flex-1">{props.error}</span>
              <button
                type="button"
                onClick={props.onRetry}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Thử lại
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Tách prefix "/plan" hoặc "/summary" đầu câu để tô màu riêng (dấu hiệu đang
// dùng 1 trong 2 lệnh đặc biệt: rà tác động hoặc báo cáo tuần chuẩn hóa).
const PLAN_PREFIX = /^(\/plan\b)([^]*)$/i;
const SUMMARY_PREFIX = /^(\/summary\b)([^]*)$/i;

export function ChatComposer(props: {
  input: string;
  setInput: (v: string) => void;
  busy: boolean;
  canStop: boolean;
  onSend: () => void;
  onStop: () => void;
  planMode: boolean;
  setPlanMode: (v: boolean) => void;
}) {
  const match = PLAN_PREFIX.exec(props.input);
  const summaryMatch = !match ? SUMMARY_PREFIX.exec(props.input) : null;
  const active = props.planMode || Boolean(match);

  return (
    <div className="border-t bg-background px-6 py-4">
      <div className="mx-auto max-w-3xl space-y-2">
        <div className="flex items-center gap-2">
          <PlanToggle checked={props.planMode} onChange={props.setPlanMode} />
          {active && (
            <span className="text-xs text-muted-foreground">
              Chế độ rà tác động: phân tích sâu kế hoạch, đối chiếu blocker / quyết
              định / việc của người khác.
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1">
            {/* Lớp đệ tô màu prefix /plan — căn khớp hoàn toàn với input trong suốt. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre rounded-md border border-transparent px-3 text-base md:text-sm"
            >
              {match ? (
                <>
                  <span className="font-semibold text-primary">{match[1]}</span>
                  <span>{match[2]}</span>
                </>
              ) : summaryMatch ? (
                <>
                  <span className="font-semibold text-primary">{summaryMatch[1]}</span>
                  <span>{summaryMatch[2]}</span>
                </>
              ) : (
                <span className="invisible">{props.input}</span>
              )}
            </div>
            <Input
              value={props.input}
              onChange={(e) => props.setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (!props.busy) props.onSend();
                }
              }}
              placeholder={
                active
                  ? "Mô tả việc bạn định làm… (VD: cuối tuần dùng phòng lab GPU train model)"
                  : "Hỏi tiếp… hoặc gõ /plan để rà tác động, /summary để báo cáo tuần"
              }
              disabled={props.busy}
              className={match || summaryMatch ? "text-transparent caret-foreground" : undefined}
            />
          </div>
          {props.canStop ? (
            <Button
              type="button"
              onClick={props.onStop}
              variant="secondary"
              size="icon"
              title="Dừng — không cần trả lời nữa"
              aria-label="Dừng"
            >
              <Square className="h-4 w-4 fill-current" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={props.onSend}
              size="icon"
              disabled={props.busy || !props.input.trim()}
              title={active ? "Rà tác động" : "Gửi"}
              aria-label={active ? "Rà tác động" : "Gửi"}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function PlanToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
        checked
          ? "border-primary bg-primary/10 text-primary"
          : "border-input text-muted-foreground hover:bg-muted"
      }`}
    >
      <span
        className={`relative h-3.5 w-6 rounded-full transition ${
          checked ? "bg-primary" : "bg-muted-foreground/40"
        }`}
      >
        <span
          className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all ${
            checked ? "left-3" : "left-0.5"
          }`}
        />
      </span>
      Plan
    </button>
  );
}
