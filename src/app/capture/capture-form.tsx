"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CapturePreview } from "@/components/capture-preview";
import type { ReconciledItem } from "@/lib/extraction/reconcile";

export function CaptureForm({
  me,
  children,
}: {
  me: { name: string; teamName: string | null };
  children?: ReactNode;
}) {
  const [rawText, setRawText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconciled, setReconciled] = useState<ReconciledItem[] | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [parsingFile, setParsingFile] = useState(false);

  async function handleFile(file: File | null) {
    if (!file) return;
    setParsingFile(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/parse-file", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi đọc file.");
      // Đổ text đã trích vào ô nhập — người dùng xem/sửa rồi mới phân tích.
      setRawText((prev) =>
        prev.trim() ? `${prev}\n\n${data.text}` : data.text,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi đọc file.");
    } finally {
      setParsingFile(false);
    }
  }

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
        body: JSON.stringify({ items }),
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
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Thu thập</h1>
      <p className="text-muted-foreground mt-1">
        Nạp tri thức từ Mail hoặc từ file — hệ thống bóc tri thức, đối chiếu với
        kho hiện có, rồi bạn duyệt trước khi lưu.
      </p>
      <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs">
        <span className="text-muted-foreground">Đóng góp với tư cách:</span>
        <span className="font-medium">{me.name}</span>
        {me.teamName && (
          <span className="text-muted-foreground">· {me.teamName}</span>
        )}
      </div>

      {children && <div className="mt-6">{children}</div>}

      <div className="mt-6 space-y-4">
        {!reconciled && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-1.5 hover:bg-muted">
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,.markdown,.csv"
                className="hidden"
                disabled={parsingFile || analyzing}
                onChange={(e) => {
                  handleFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
              {parsingFile ? "Đang đọc file…" : "Tải file (PDF / DOCX / TXT)"}
            </label>
            <span className="text-xs text-muted-foreground">
              Nội dung trích từ file sẽ đổ vào ô dán text để bạn xem lại trước khi phân tích.
            </span>
            {!showPaste && (
              <button
                type="button"
                onClick={() => setShowPaste(true)}
                className="text-xs font-medium text-primary underline-offset-2 hover:underline"
              >
                Dán text thủ công
              </button>
            )}
          </div>
        )}
        {(showPaste || rawText.trim() || reconciled) && (
          <Textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Dán đoạn chat, meeting notes, weekly update — hoặc tải file PDF/DOCX ở trên..."
            className="min-h-48 font-mono text-sm"
            disabled={analyzing || !!reconciled}
          />
        )}

        <div className="flex flex-wrap items-center gap-3">
          {!reconciled ? (
            (showPaste || rawText.trim()) && (
              <Button
                onClick={handleAnalyze}
                disabled={analyzing || !rawText.trim()}
              >
                {analyzing ? "Đang phân tích & đối chiếu..." : "Phân tích"}
              </Button>
            )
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
            <a href="/ask" className="underline">
              Về trợ lý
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
    </div>
  );
}
