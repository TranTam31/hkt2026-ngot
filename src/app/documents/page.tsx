import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listSourceDocuments } from "@/lib/ingestion/queries";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { DocumentIngestForm } from "./document-ingest-form";

export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const documents = await listSourceDocuments(me.id);

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Tài liệu nguồn</h1>
      <p className="mt-1 text-muted-foreground">
        Mỗi lần cập nhật tạo một phiên bản bất biến; tri thức mới được thêm,
        tri thức thay đổi được nối lịch sử, phần trùng được dùng lại.
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Nguồn mới được giữ riêng tư mặc định; AI của người khác không thể đọc
        nội dung hoặc trích dẫn từ nguồn của bạn.
      </p>

      <div className="mt-7">
        <DocumentIngestForm documents={documents} />
      </div>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Kho tài liệu ({documents.length})</h2>
        {documents.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Chưa có tài liệu nào.</p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {documents.map((document) => (
              <Link key={document.id} href={`/documents/${document.id}`}>
                <Card className="h-full transition-colors hover:bg-muted/40">
                  <CardContent className="space-y-2 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-medium">{document.name}</span>
                      <div className="flex shrink-0 gap-1.5">
                        <Badge variant="outline">
                          {document.visibility === "private" ? "Riêng tư" : "Tổ chức"}
                        </Badge>
                        <Badge variant="secondary">bản {document.latestVersion}</Badge>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {document.kind.toUpperCase()} · cập nhật {new Date(document.updatedAt).toLocaleString("vi-VN")}
                      {document.authorName && ` · ${document.authorName}`}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
