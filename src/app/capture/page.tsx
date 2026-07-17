"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { ExtractedItem } from "@/lib/extraction/schema";

type UserOpt = { id: string; name: string; active: boolean };

const TYPE_COLORS: Record<string, string> = {
  decision: "bg-blue-100 text-blue-800",
  blocker: "bg-red-100 text-red-800",
  status: "bg-slate-100 text-slate-800",
  risk: "bg-amber-100 text-amber-800",
  duplication: "bg-purple-100 text-purple-800",
  action_item: "bg-green-100 text-green-800",
  question: "bg-cyan-100 text-cyan-800",
};

export default function CapturePage() {
  const [rawText, setRawText] = useState("");
  const [authorId, setAuthorId] = useState<string>("");
  const [users, setUsers] = useState<UserOpt[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ExtractedItem[] | null>(null);

  useEffect(() => {
    fetch("/api/users")
      .then((r) => r.json())
      .then((d) => setUsers(d.users ?? []))
      .catch(() => {});
  }, []);

  async function handleExtract() {
    setLoading(true);
    setError(null);
    setItems(null);
    try {
      const res = await fetch("/api/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText, authorId: authorId || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi");
      setItems(data.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Capture</h1>
      <p className="text-muted-foreground mt-1">
        Dán đoạn chat/notes lộn xộn — hệ thống tự bóc ra tri thức có cấu trúc.
      </p>

      <div className="mt-6 space-y-4">
        <Textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Dán đoạn chat, meeting notes, hoặc weekly update vào đây..."
          className="min-h-48 font-mono text-sm"
        />

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm text-muted-foreground">
            Người đóng góp:
            <select
              value={authorId}
              onChange={(e) => setAuthorId(e.target.value)}
              className="ml-2 rounded-md border border-input bg-background px-2 py-1 text-sm"
            >
              <option value="">(không xác định)</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.active ? "" : " (đã rời)"}
                </option>
              ))}
            </select>
          </label>

          <Button onClick={handleExtract} disabled={loading || !rawText.trim()}>
            {loading ? "Đang bóc tách..." : "Extract"}
          </Button>
        </div>

        {error && (
          <div className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {items && items.length === 0 && (
          <div className="text-muted-foreground text-sm">
            Không tìm thấy tri thức nào đáng lưu (chỉ toàn nhiễu).
          </div>
        )}

        {items && items.length > 0 && (
          <div className="space-y-4">
            <div className="text-sm text-muted-foreground">
              Đã bóc &amp; lưu {items.length} mẩu tri thức:
            </div>
            {items.map((it, i) => (
              <Card key={i}>
                <CardHeader className="pb-2">
                  <div className="flex items-center gap-2">
                    <Badge
                      className={TYPE_COLORS[it.type] ?? "bg-slate-100 text-slate-800"}
                    >
                      {it.type}
                    </Badge>
                    <CardTitle className="text-base">{it.title}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {it.body && <p>{it.body}</p>}

                  {Object.keys(it.attributes).length > 0 && (
                    <div className="rounded-md bg-muted px-3 py-2 font-mono text-xs">
                      {Object.entries(it.attributes).map(([k, v]) => (
                        <div key={k}>
                          <span className="text-muted-foreground">{k}:</span>{" "}
                          {String(v)}
                        </div>
                      ))}
                    </div>
                  )}

                  {it.people.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {it.people.map((p, j) => (
                        <Badge
                          key={j}
                          variant={p.resolved ? "secondary" : "outline"}
                          className={p.resolved ? "" : "border-dashed text-amber-700"}
                        >
                          {p.relation}: {p.raw_name}
                          {p.resolved ? " ✓" : " (chưa resolve)"}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <details className="text-muted-foreground">
                    <summary className="cursor-pointer text-xs">
                      Nguồn gốc
                    </summary>
                    <p className="mt-1 border-l-2 pl-3 text-xs italic">
                      {it.source_span}
                    </p>
                  </details>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
