"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { isCanonicalKnowledge } from "@/lib/knowledge/metadata";

type Source = {
  id: string;
  type: string;
  title: string;
  body: string;
  sourceText: string;
  sourceLink: string | null;
  attributes: Record<string, unknown>;
  createdAt: string;
  authorName: string | null;
  authorActive: boolean | null;
};

type AskResult = {
  answer: string;
  sources: Source[];
  found: boolean;
};

const SUGGESTED = [
  "Tại sao chọn database này?",
  "Có blocker nào đang tồn tại không?",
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

      <div className="mt-6 flex gap-2">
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
                        <Badge variant="outline">[Nguồn {i + 1}]</Badge>
                        <Badge variant="secondary">{s.type}</Badge>
                        {isCanonicalKnowledge(s.attributes) && (
                          <Badge className="bg-emerald-100 text-emerald-800">
                            ✓ Tri thức chuẩn
                          </Badge>
                        )}
                        {typeof s.attributes?.truth_status === "string" && (
                          <Badge variant="outline">
                            {s.attributes.truth_status}
                          </Badge>
                        )}
                        <span className="font-medium">{s.title}</span>
                      </div>
                      <p className="border-l-2 pl-3 text-xs italic text-muted-foreground">
                        {s.sourceText}
                      </p>
                      <div className="text-xs text-muted-foreground">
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
                      </div>
                      {s.sourceLink && (
                        <div className="break-all text-xs text-muted-foreground">
                          Tài liệu gốc: {" "}
                          {/^https?:\/\//i.test(s.sourceLink) ? (
                            <a
                              href={s.sourceLink}
                              target="_blank"
                              rel="noreferrer"
                              className="underline"
                            >
                              {s.sourceLink}
                            </a>
                          ) : (
                            <code>{s.sourceLink}</code>
                          )}
                        </div>
                      )}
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
