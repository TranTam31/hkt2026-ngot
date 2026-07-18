"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CapturePreview } from "@/components/capture-preview";
import type { ReconciledItem } from "@/lib/extraction/reconcile";
import type { DocumentCommitInput } from "@/lib/ingestion/types";
import type { SourceDocumentSummary } from "@/lib/ingestion/queries";

type AnalyzeResult = {
  reconciled: ReconciledItem[];
  source: DocumentCommitInput;
  plan: {
    document: { id: string; name: string; latestVersion: number } | null;
    exactVersion: { id: string; version: number; createdAt: string } | null;
    nextVersion: number;
  };
  exactDuplicate: boolean;
  analysisReceipt?: string;
};

export function DocumentIngestForm({
  documents,
}: {
  documents: SourceDocumentSummary[];
}) {
  const router = useRouter();
  const [inputKind, setInputKind] = useState<"file" | "text">("file");
  const [documentId, setDocumentId] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selectedDocument = useMemo(
    () => documents.find((document) => document.id === documentId) ?? null,
    [documentId, documents],
  );
  const inferredFileName = file?.name.replace(/\.[^.]+$/, "").trim() ?? "";
  const canAnalyze =
    !analyzing &&
    !result &&
    (inputKind === "file" ? Boolean(file) : Boolean(text.trim())) &&
    (Boolean(documentId) ||
      Boolean(sourceName.trim()) ||
      (inputKind === "file" && Boolean(inferredFileName)));

  function resetAnalysis() {
    setResult(null);
    setSelected([]);
    setError(null);
  }

  async function analyze() {
    const form = new FormData();
    form.set("documentId", documentId);
    form.set(
      "sourceName",
      (selectedDocument?.name ?? sourceName.trim()) || inferredFileName,
    );
    if (inputKind === "file" && file) form.set("file", file);
    if (inputKind === "text") form.set("text", text);

    setAnalyzing(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/ingestion/analyze", {
        method: "POST",
        body: form,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Không phân tích được tài liệu.");
      const analyzed = data as AnalyzeResult;
      setResult(analyzed);
      // AI đề xuất sẵn để giảm thao tác; người dùng vẫn có thể bỏ chọn trước
      // lần xác nhận công bố. Nút lưu riêng luôn gửi danh sách rỗng.
      setSelected(analyzed.reconciled.map(() => true));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Lỗi không xác định");
    } finally {
      setAnalyzing(false);
    }
  }

  async function commit(publishSelected: boolean) {
    if (!result || result.exactDuplicate || !result.analysisReceipt) return;
    const items = publishSelected
      ? result.reconciled
          .filter((_, index) => selected[index])
          .map((entry) => ({
            item: entry.item,
            embedding: entry.embedding,
            verdict: entry.verdict,
            targetId: entry.targetId,
          }))
      : [];

    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/ingestion/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          document: result.source,
          analysisReceipt: result.analysisReceipt,
          publishConfirmed: publishSelected,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Không lưu được tài liệu.");

      const saved = data.saved as Array<{ action: string }>;
      const created = saved.filter((item) => item.action === "created").length;
      const versioned = saved.filter((item) => item.action === "versioned").length;
      const reused = saved.filter((item) => item.action === "reused").length;
      const indexStatus =
        data.document.contextIndexed === false
          ? " Nguồn đã được giữ nguyên vẹn nhưng chưa có chỉ mục ngữ nghĩa."
          : "";
      setSuccess(
        publishSelected
          ? `Đã lưu riêng nguồn “${data.document.name}” bản ${data.document.version} và công bố ${created + versioned + reused} tri thức đã chọn.${indexStatus}`
          : `Đã lưu riêng nguồn “${data.document.name}” bản ${data.document.version}. Nội dung chưa được đưa vào kho tri thức chuẩn.${indexStatus}`,
      );
      setResult(null);
      setSelected([]);
      setText("");
      setFile(null);
      setSourceName("");
      setDocumentId("");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Lỗi không xác định");
    } finally {
      setSaving(false);
    }
  }

  const selectedCount = selected.filter(Boolean).length;

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Thêm nguồn ngữ cảnh</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Email, hội thoại, biên bản hoặc tài liệu được lưu riêng tư mặc định.
            AI tự lập chỉ mục nhưng không tự công bố thành tri thức chuẩn.
          </p>
        </div>
        <div className="inline-flex rounded-md border p-1 text-sm">
          {(["file", "text"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                setInputKind(kind);
                resetAnalysis();
              }}
              className={`rounded px-3 py-1.5 ${
                inputKind === kind ? "bg-foreground text-background" : "text-muted-foreground"
              }`}
              disabled={analyzing || saving}
            >
              {kind === "file" ? "Tải file" : "Dán text"}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="document-lineage" className="mb-1.5 block text-sm font-medium">
            Lưu thành
          </label>
          <select
            id="document-lineage"
            value={documentId}
            onChange={(event) => {
              setDocumentId(event.target.value);
              resetAnalysis();
            }}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            disabled={analyzing || saving || Boolean(result)}
          >
            <option value="">Tài liệu mới</option>
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                Phiên bản mới của {document.name} (đang ở bản {document.latestVersion})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="source-name" className="mb-1.5 block text-sm font-medium">
            Tên tài liệu
          </label>
          <Input
            id="source-name"
            value={selectedDocument?.name ?? sourceName}
            onChange={(event) => setSourceName(event.target.value)}
            placeholder="VD: SOP vận hành sự kiện"
            disabled={Boolean(documentId) || analyzing || saving || Boolean(result)}
          />
        </div>
      </div>

      <div className="mt-4">
        {inputKind === "file" ? (
          <div>
            <label htmlFor="source-file" className="mb-1.5 block text-sm font-medium">
              File nguồn
            </label>
            <Input
              id="source-file"
              type="file"
              accept=".txt,.md,.markdown,.csv,.pdf,.docx,image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => {
                const nextFile = event.target.files?.[0] ?? null;
                setFile(nextFile);
                if (!documentId && !sourceName.trim() && nextFile) {
                  setSourceName(nextFile.name.replace(/\.[^.]+$/, ""));
                }
              }}
              disabled={analyzing || saving || Boolean(result)}
            />
          </div>
        ) : (
          <div>
            <label htmlFor="source-text" className="mb-1.5 block text-sm font-medium">
              Nội dung nguồn
            </label>
            <Textarea
              id="source-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="min-h-48 font-mono text-sm"
              placeholder="Dán chính sách, biên bản, SOP hoặc tài liệu lõi vào đây..."
              disabled={analyzing || saving || Boolean(result)}
            />
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {!result ? (
          <Button onClick={analyze} disabled={!canAnalyze}>
            {analyzing ? "Đang parse/OCR và đối chiếu..." : "Phân tích tài liệu"}
          </Button>
        ) : !result.exactDuplicate ? (
          <>
            {selectedCount > 0 && (
              <Button
                variant="outline"
                onClick={() => commit(true)}
                disabled={saving}
              >
                {saving
                  ? "Đang lưu và lập chỉ mục..."
                  : `Lưu và công bố ${selectedCount} tri thức AI đề xuất`}
              </Button>
            )}
            <Button
              onClick={() => commit(false)}
              disabled={saving}
            >
              {saving ? "Đang lưu..." : "Chỉ lưu nguồn riêng"}
            </Button>
            <Button variant="outline" onClick={resetAnalysis} disabled={saving}>
              Phân tích lại
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={resetAnalysis}>
            Chọn nội dung khác
          </Button>
        )}
      </div>

      {error && (
        <div className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="mt-4 rounded-md bg-green-50 px-4 py-3 text-sm text-green-700" role="status">
          {success}
        </div>
      )}

      {result?.exactDuplicate && (
        <div className="mt-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Nội dung này giống hệt bản {result.plan.exactVersion?.version} đã lưu.
          Hệ thống không tạo thêm bản trùng.
        </div>
      )}

      {result && !result.exactDuplicate && (
        <div className="mt-6 space-y-4">
          <div className="rounded-md bg-muted px-4 py-3 text-sm">
            Sẽ tạo <strong>bản {result.plan.nextVersion}</strong> của {result.source.name}.
            AI tìm thấy {result.reconciled.length} candidate và đã chọn sẵn các
            đề xuất để giảm thao tác. Không candidate nào được công bố nếu bạn chỉ
            bấm “Chỉ lưu nguồn riêng”.
          </div>
          {result.reconciled.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Không có candidate đáng công bố; nguồn vẫn được lập chỉ mục riêng để
              hỗ trợ công việc của chính bạn.
            </p>
          )}
          {result.reconciled.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Bỏ chọn mẩu nào bạn không muốn chia sẻ cho toàn tổ chức. Nội dung
              không chọn vẫn là ngữ cảnh riêng tư.
            </p>
          )}
          {result.reconciled.map((entry, index) => (
            <CapturePreview
              key={`${entry.item.type}-${index}`}
              entry={entry}
              selected={selected[index] ?? false}
              onToggle={(value) =>
                setSelected((previous) => {
                  const next = [...previous];
                  next[index] = value;
                  return next;
                })
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}
