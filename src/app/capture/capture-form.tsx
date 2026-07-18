"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CapturePreview } from "@/components/capture-preview";
import type { ReconciledItem } from "@/lib/extraction/reconcile";
import {
  CaptureModePicker,
  type CaptureMode,
} from "@/components/work-intent/mode-picker";
import { PlanWorkflow } from "@/components/work-intent/plan-workflow";

export function CaptureForm({
  me,
}: {
  me: { name: string; teamName: string | null };
}) {
  const [mode, setMode] = useState<CaptureMode>("plan");
  const [planBusy, setPlanBusy] = useState(false);
  const [rawText, setRawText] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconciled, setReconciled] = useState<ReconciledItem[] | null>(null);
  const [analysisReceipt, setAnalysisReceipt] = useState<string | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function handleAnalyze() {
    setAnalyzing(true);
    setError(null);
    setReconciled(null);
    setAnalysisReceipt(null);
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
      setAnalysisReceipt(data.analysisReceipt ?? null);
      // Mặc định chọn tất cả TRỪ duplicate.
      setSelected(list.map((r) => r.verdict !== "duplicate"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleCommit() {
    if (!reconciled || !analysisReceipt) return;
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
        body: JSON.stringify({ items, analysisReceipt, rawText }),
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
      setAnalysisReceipt(null);
      setRawText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
    } finally {
      setSaving(false);
    }
  }

  const selectedCount = selected.filter(Boolean).length;

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Ghi nhận công việc</h1>
      <p className="text-muted-foreground mt-1">
        Kiểm tra một kế hoạch trước khi chốt, hoặc đưa nội dung đã xảy ra vào bộ
        nhớ tổ chức.
      </p>
      <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs">
        <span className="text-muted-foreground">Đang thao tác với tư cách:</span>
        <span className="font-medium">{me.name}</span>
        {me.teamName && (
          <span className="text-muted-foreground">· {me.teamName}</span>
        )}
      </div>

      <div className="mt-6">
        <CaptureModePicker
          value={mode}
          onChange={setMode}
          disabled={analyzing || saving || planBusy}
        />
      </div>

      {mode === "plan" ? (
        <div className="mt-8">
          <PlanWorkflow onBusyChange={setPlanBusy} />
        </div>
      ) : (
        <div className="mt-8 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Ghi nhận nội dung đã xảy ra</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Dán chat, biên bản hoặc cập nhật thực tế. Hệ thống sẽ bóc tri thức,
              đối chiếu với kho hiện có, rồi để bạn duyệt trước khi lưu.
            </p>
          </div>

          <label htmlFor="fact-capture-text" className="sr-only">
            Nội dung đã xảy ra cần ghi nhận
          </label>
          <Textarea
            id="fact-capture-text"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Dán đoạn chat, meeting notes, hoặc weekly update vào đây..."
            className="min-h-48 font-mono text-sm"
            disabled={analyzing || !!reconciled}
          />

          <div className="flex flex-wrap items-center gap-3">
            {!reconciled ? (
              <Button
                onClick={handleAnalyze}
                disabled={analyzing || !rawText.trim()}
              >
                {analyzing ? "Đang phân tích & đối chiếu..." : "Phân tích"}
              </Button>
            ) : (
              <>
                <Button
                  onClick={handleCommit}
                  disabled={saving || selectedCount === 0}
                >
                  {saving ? "Đang lưu..." : `Xác nhận lưu (${selectedCount})`}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setReconciled(null);
                    setAnalysisReceipt(null);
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
            <div
              className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700"
              role="alert"
              aria-live="assertive"
            >
              {error}
            </div>
          )}

          {savedMsg && (
            <div
              className="rounded-md bg-green-50 px-4 py-3 text-sm text-green-700"
              role="status"
            >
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
      )}
    </main>
  );
}
