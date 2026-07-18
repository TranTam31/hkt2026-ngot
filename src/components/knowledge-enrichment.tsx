"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpenCheck, CheckCircle2, Database, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CapturePreview } from "@/components/capture-preview";
import { KnowledgeCard } from "@/components/knowledge-card";
import type { ItemRow } from "@/lib/db/queries";
import type { ReconciledItem } from "@/lib/extraction/reconcile";

type SignedReconciledItem = ReconciledItem & { approvalToken: string };

type UserOption = {
  id: string;
  name: string;
  active: boolean;
  role: string | null;
};

function splitTags(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ).slice(0, 10);
}

export function KnowledgeEnrichment({
  initialItems,
}: {
  initialItems: ItemRow[];
}) {
  const router = useRouter();
  const [users, setUsers] = useState<UserOption[]>([]);
  const [authorId, setAuthorId] = useState("");
  const [sourceTitle, setSourceTitle] = useState("");
  const [sourceLink, setSourceLink] = useState("");
  const [domain, setDomain] = useState("");
  const [effectiveDate, setEffectiveDate] = useState("");
  const [tags, setTags] = useState("");
  const [rawText, setRawText] = useState("");
  const [reconciled, setReconciled] = useState<SignedReconciledItem[] | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/users")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Không tải được danh bạ.");
        setUsers(data.users ?? []);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "Không tải được danh bạ."),
      );
  }, []);

  const activeUsers = useMemo(() => users.filter((user) => user.active), [users]);
  const selectedCount = selected.filter(Boolean).length;
  const locked = analyzing || saving || reconciled !== null;

  function payload() {
    return {
      authorId,
      sourceTitle,
      sourceLink,
      domain,
      effectiveDate,
      tags: splitTags(tags),
      rawText,
    };
  }

  async function handleAnalyze() {
    setAnalyzing(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/knowledge/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Không thể phân tích nguồn.");

      const entries: SignedReconciledItem[] = data.reconciled ?? [];
      setReconciled(entries);
      setSelected(
        entries.map((entry) => {
          if (entry.verdict !== "duplicate") return true;
          const target = entry.related.find(
            (related) => related.id === entry.targetId,
          );
          // Nội dung trùng nguồn thường vẫn là giá trị mới: chuyên gia đang
          // chứng thực nó. Chỉ bỏ chọn khi đã có một bản canonical tương đương.
          return !!target && !target.canonical;
        }),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Lỗi không xác định.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleCommit() {
    if (!reconciled) return;
    const items = reconciled
      .filter((_, index) => selected[index])
      .map((entry) => ({
        item: entry.item,
        embedding: entry.embedding,
        verdict: entry.verdict,
        targetId: entry.targetId,
        approvalToken: entry.approvalToken,
      }));

    if (items.length === 0) {
      setError("Chưa chọn mẩu tri thức nào để xuất bản.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/knowledge/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload(), items }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Không thể xuất bản nguồn.");

      const savedCount = data.saved?.length ?? 0;
      const supersededCount = (data.saved ?? []).filter(
        (item: { verdict: string }) => item.verdict === "supersedes",
      ).length;
      setSuccess(
        savedCount > 0
          ? `Đã xuất bản ${savedCount} mẩu tri thức chuẩn${
              supersededCount
                ? `; ${supersededCount} mẩu cũ được giữ lại trong lịch sử và ngừng hiệu lực`
                : ""
            }. RAG có thể sử dụng ngay từ lần hỏi tiếp theo.`
          : "Không tạo bản ghi mới vì nội dung đã trùng với tri thức trong kho.",
      );
      setReconciled(null);
      setSelected([]);
      setSourceTitle("");
      setSourceLink("");
      setEffectiveDate("");
      setTags("");
      setRawText("");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Lỗi không xác định.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <BookOpenCheck className="size-6" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight">Làm giàu tri thức chuẩn</h1>
          </div>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Chuyên gia bổ sung tài liệu đã kiểm chứng. Hệ thống bóc tách, đối chiếu
            với bộ nhớ hiện có và chỉ xuất bản sau khi người dùng duyệt.
          </p>
        </div>
        <Badge className="bg-emerald-100 text-emerald-800">
          <ShieldCheck /> Nguồn chuyên gia
        </Badge>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Khai báo nguồn đã kiểm chứng</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">
                Tên nguồn <span className="text-red-600">*</span>
                <Input
                  value={sourceTitle}
                  onChange={(event) => setSourceTitle(event.target.value)}
                  placeholder="VD: Quy trình xử lý sự cố 2026"
                  disabled={locked}
                  maxLength={200}
                />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Người xác nhận <span className="text-red-600">*</span>
                <select
                  value={authorId}
                  onChange={(event) => setAuthorId(event.target.value)}
                  disabled={locked}
                  className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm disabled:opacity-50"
                >
                  <option value="">Chọn chuyên gia</option>
                  {activeUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name}{user.role ? ` — ${user.role}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Lĩnh vực <span className="text-red-600">*</span>
                <Input
                  value={domain}
                  onChange={(event) => setDomain(event.target.value)}
                  placeholder="VD: Vận hành sự kiện"
                  disabled={locked}
                  maxLength={100}
                />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Ngày hiệu lực
                <Input
                  type="date"
                  value={effectiveDate}
                  onChange={(event) => setEffectiveDate(event.target.value)}
                  disabled={locked}
                />
                <span className="block text-xs font-normal text-muted-foreground">
                  Để trống nếu có hiệu lực ngay; MVP chưa hỗ trợ lên lịch.
                </span>
              </label>
            </div>

            <label className="block space-y-1.5 text-sm font-medium">
              Link tài liệu gốc
              <Input
                type="url"
                value={sourceLink}
                onChange={(event) => setSourceLink(event.target.value)}
                placeholder="https://... (không bắt buộc)"
                disabled={locked}
                maxLength={2_000}
              />
            </label>

            <label className="block space-y-1.5 text-sm font-medium">
              Nhãn tìm kiếm
              <Input
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="incident, volunteer, escalation (phân cách bằng dấu phẩy)"
                disabled={locked}
              />
            </label>

            <label className="block space-y-1.5 text-sm font-medium">
              Nội dung chuẩn <span className="text-red-600">*</span>
              <Textarea
                value={rawText}
                onChange={(event) => setRawText(event.target.value)}
                placeholder="Dán chính sách, quy trình, định nghĩa hoặc hướng dẫn đã được chuyên gia kiểm chứng..."
                className="min-h-64 text-sm leading-relaxed"
                disabled={locked}
                maxLength={50_000}
              />
              <span className="block text-right text-xs font-normal text-muted-foreground">
                {rawText.length.toLocaleString("vi-VN")}/50.000 ký tự
              </span>
            </label>

            {!reconciled ? (
              <Button
                onClick={handleAnalyze}
                disabled={
                  analyzing ||
                  !authorId ||
                  !sourceTitle.trim() ||
                  !domain.trim() ||
                  rawText.trim().length < 20
                }
              >
                {analyzing ? "Đang phân tích & đối chiếu..." : "Phân tích nguồn"}
              </Button>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={handleCommit}
                  disabled={saving || selectedCount === 0}
                >
                  {saving
                    ? "Đang xuất bản..."
                    : `Xác nhận & xuất bản (${selectedCount})`}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setReconciled(null);
                    setSelected([]);
                    setError(null);
                  }}
                  disabled={saving}
                >
                  Quay lại chỉnh nguồn
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Nguồn chuẩn đi đâu?</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex gap-3">
                <Database className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p>
                  Lưu vào cùng kho <code>knowledge_item</code>, có embedding,
                  nguồn gốc và người xác nhận.
                </p>
              </div>
              <div className="flex gap-3">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p>
                  Được ưu tiên khi RAG trả lời chính sách, quy trình và định nghĩa
                  hiện hành có liên quan.
                </p>
              </div>
              <div className="flex gap-3">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p>
                  Bản cũ không bị xóa khi có thay đổi; hệ thống giữ lịch sử và chỉ
                  ngừng dùng bản đã bị thay thế cho câu trả lời hiện tại.
                </p>
              </div>
            </CardContent>
          </Card>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
            Việc chọn người xác nhận hiện là attribution phục vụ MVP, chưa thay thế
            đăng nhập và phân quyền chuyên gia ở môi trường production.
          </div>
        </div>
      </div>

      {error && (
        <div className="mt-5 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="mt-5 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {success} <a className="font-medium underline" href="/ask">Thử hỏi RAG</a>
        </div>
      )}

      {reconciled && (
        <section className="mt-10">
          <div className="mb-4">
            <h2 className="text-lg font-semibold">2. Chuyên gia duyệt trước khi xuất bản</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Nội dung trùng một nguồn thường vẫn được chọn để chuyên gia chứng
              thực; chỉ bỏ chọn khi đã có bản chuẩn tương đương. “Thay thế” chỉ
              vô hiệu hóa một phiên bản chuẩn cũ, không viết lại dữ liệu lịch sử.
            </p>
          </div>
          {reconciled.length === 0 ? (
            <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
              Không tìm thấy mẩu tri thức có giá trị lâu dài trong nguồn này.
            </div>
          ) : (
            <div className="space-y-4">
              {reconciled.map((entry, index) => (
                <CapturePreview
                  key={`${entry.item.title}-${index}`}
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
      )}

      <section className="mt-12 border-t pt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Tri thức chuẩn đang có hiệu lực</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Đây là các item chuyên gia đã xác nhận và RAG được phép ưu tiên.
            </p>
          </div>
          <Badge variant="outline">{initialItems.length} item</Badge>
        </div>
        {initialItems.length === 0 ? (
          <div className="rounded-md border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
            Chưa có tri thức chuẩn nào. Nguồn đầu tiên sẽ xuất hiện tại đây sau khi
            được duyệt và xuất bản.
          </div>
        ) : (
          <div className="space-y-3">
            {initialItems.map((item) => (
              <KnowledgeCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
