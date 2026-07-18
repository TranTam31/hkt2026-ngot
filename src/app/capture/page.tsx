"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CapturePreview } from "@/components/capture-preview";
import type { ReconciledItem } from "@/lib/extraction/reconcile";

type UserOpt = { id: string; name: string; active: boolean };

export default function CapturePage() {
  const [rawText, setRawText] = useState("");
  const [authorId, setAuthorId] = useState("");
  const [users, setUsers] = useState<UserOpt[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconciled, setReconciled] = useState<ReconciledItem[] | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/users")
      .then((r) => r.json())
      .then((d) => setUsers(d.users ?? []))
      .catch(() => {});
  }, []);

  async function handleAnalyze() {
    setAnalyzing(true);
    setError(null);
    setReconciled(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/capture/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi");
      const list: ReconciledItem[] = data.reconciled ?? [];
      setReconciled(list);
      // Mặc định chọn tất cả TRỪ duplicate.
      setSelected(list.map((r) => r.verdict !== "duplicate"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleCommit() {
    if (!reconciled) return;
    const items = reconciled
      .filter((_, i) => selected[i])
      .map((r) => ({
        item: r.item,
        embedding: r.embedding,
        verdict: r.verdict,
        targetId: r.targetId,
      }));
    if (items.length === 0) {
      setError("Chưa chọn item nào để lưu.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/capture/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, authorId: authorId || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi");
      const saved = data.saved ?? [];
      const superseded = saved.filter(
        (s: { verdict: string }) => s.verdict === "supersedes",
      ).length;
      setSavedMsg(
        `Đã lưu ${saved.length} tri thức vào kho${
          superseded ? ` (${superseded} thay thế tri thức cũ)` : ""
        }.`,
      );
      setReconciled(null);
      setRawText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setSaving(false);
    }
  }

  const selectedCount = selected.filter(Boolean).length;

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Capture</h1>
      <p className="text-muted-foreground mt-1">
        Dán đoạn chat/notes — hệ thống bóc tri thức, đối chiếu với kho hiện có,
        rồi bạn duyệt trước khi lưu.
      </p>

      <div className="mt-6 space-y-4">
        <Textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Dán đoạn chat, meeting notes, hoặc weekly update vào đây..."
          className="min-h-48 font-mono text-sm"
          disabled={analyzing || !!reconciled}
        />

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-muted-foreground text-sm">
            Người đóng góp:
            <select
              value={authorId}
              onChange={(e) => setAuthorId(e.target.value)}
              className="border-input bg-background ml-2 rounded-md border px-2 py-1 text-sm"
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

          {!reconciled ? (
            <Button
              onClick={handleAnalyze}
              disabled={analyzing || !rawText.trim()}
            >
              {analyzing ? "Đang phân tích & đối chiếu..." : "Phân tích"}
            </Button>
          ) : (
            <>
              <Button onClick={handleCommit} disabled={saving || selectedCount === 0}>
                {saving ? "Đang lưu..." : `Xác nhận lưu (${selectedCount})`}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setReconciled(null);
                  setError(null);
                }}
                disabled={saving}
              >
                Hủy
              </Button>
            </>
          )}
        </div>

        {error && (
          <div className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {savedMsg && (
          <div className="rounded-md bg-green-50 px-4 py-3 text-sm text-green-700">
            {savedMsg}{" "}
            <a href="/dashboard" className="underline">
              Xem dashboard
            </a>
          </div>
        )}

        {reconciled && reconciled.length === 0 && (
          <div className="text-muted-foreground text-sm">
            Không tìm thấy tri thức nào đáng lưu (chỉ toàn nhiễu).
          </div>
        )}

        {reconciled && reconciled.length > 0 && (
          <div className="space-y-4">
            <div className="text-muted-foreground text-sm">
              Tìm thấy {reconciled.length} mẩu tri thức. Bỏ tick những mục không
              muốn lưu (mục trùng lặp đã tự bỏ chọn):
            </div>
            {reconciled.map((entry, i) => (
              <CapturePreview
                key={i}
                entry={entry}
                selected={selected[i] ?? false}
                onToggle={(v) =>
                  setSelected((prev) => {
                    const next = [...prev];
                    next[i] = v;
                    return next;
                  })
                }
              />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
