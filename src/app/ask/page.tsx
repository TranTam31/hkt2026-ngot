"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

type Source = {
  id: string;
  type: string;
  title: string;
  body: string;
  sourceText: string;
  sourceLink: string | null;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
  revision: number;
  isCurrent: boolean;
  sourceName: string | null;
  sourceVersion: number | null;
  sourceLocator: Record<string, unknown>;
  sourceNumber?: number;
};

type AskResult = {
  answer: string;
  sources: Source[];
  found: boolean;
  retrievalMode: "current" | "history";
};

const SUGGESTED = [
  "Tại sao chọn database này?",
  "Có blocker nào đang tồn tại không?",
  "Quyết định này đã thay đổi qua các phiên bản như thế nào?",
  "Ai biết về rate limit của cổng thanh toán?",
];

export default function AskPage() {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AskResult | null>(null);

  async function ask(q?: string) {
    const query = (q ?? question).trim();
    if (!query) return;
    if (q) setQuestion(q);
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: query }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi");
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Hỏi bộ nhớ tổ chức</h1>
      <p className="text-muted-foreground mt-1">
        Hỏi bằng tiếng Việt tự nhiên — câu trả lời luôn kèm nguồn gốc.
      </p>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <Input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && ask()}
          placeholder="VD: Tại sao chọn PostgreSQL?"
        />
        <Button onClick={() => ask()} disabled={loading || !question.trim()}>
          {loading ? "Đang tìm..." : "Hỏi"}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {SUGGESTED.map((s) => (
          <button
            key={s}
            onClick={() => ask(s)}
            disabled={loading}
            className="rounded-full border px-3 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-6 space-y-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Trả lời</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mb-2 text-xs text-muted-foreground">
                Chế độ:{" "}
                {result.retrievalMode === "history"
                  ? "lịch sử phiên bản"
                  : "dữ liệu hiện hành"}
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">
                {result.answer}
              </p>
            </CardContent>
          </Card>

          {result.found && result.sources.length > 0 && (
            <div>
              <div className="mb-2 text-sm font-medium text-muted-foreground">
                Nguồn ({result.sources.length})
              </div>
              <div className="space-y-3">
                {result.sources.map((s, i) => (
                  <Card key={s.id}>
                    <CardContent className="space-y-2 py-4 text-sm">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">
                          [Nguồn {s.sourceNumber ?? i + 1}]
                        </Badge>
                        <Badge variant="secondary">{s.type}</Badge>
                        <Badge variant={s.isCurrent ? "secondary" : "outline"}>
                          r{s.revision} · {s.isCurrent ? "hiện hành" : "lịch sử"}
                        </Badge>
                        <span className="font-medium">{s.title}</span>
                      </div>
                      <p className="border-l-2 pl-3 text-xs italic text-muted-foreground">
                        {s.sourceText}
                      </p>
                      <div className="text-xs text-muted-foreground">
                        {s.sourceName && (
                          <div className="mb-1">
                            Tài liệu: <span className="font-medium">{s.sourceName}</span>
                            {s.sourceVersion !== null && ` · bản ${s.sourceVersion}`}
                            {Object.keys(s.sourceLocator ?? {}).length > 0 &&
                              ` · ${JSON.stringify(s.sourceLocator)}`}
                          </div>
                        )}
                        {s.authorName ? (
                          <>
                            Đóng góp bởi{" "}
                            <span className="font-medium">{s.authorName}</span>
                            {s.authorActive === false && (
                              <span className="ml-1 text-amber-700">
                                (đã rời tổ chức)
                              </span>
                            )}
                          </>
                        ) : (
                          "Người đóng góp: không rõ"
                        )}
                        {s.sourceLink &&
                          (/^(https?:\/\/|\/)/.test(s.sourceLink) ? (
                            <a
                              href={s.sourceLink}
                              className="ml-2 underline"
                              target={s.sourceLink.startsWith("http") ? "_blank" : undefined}
                              rel="noreferrer"
                            >
                              Mở nguồn
                            </a>
                          ) : (
                            <span className="ml-2">· {s.sourceLink}</span>
                          ))}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
