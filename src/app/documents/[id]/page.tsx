import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getSourceDocumentDetail } from "@/lib/ingestion/queries";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

export default async function DocumentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const document = await getSourceDocumentDetail(id, me.id);
  if (!document) notFound();
  const requestedVersion = Number(query.version);

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{document.name}</h1>
        <Badge variant="outline">
          {document.visibility === "private" ? "Riêng tư" : "Tổ chức"}
        </Badge>
        <Badge variant="secondary">bản hiện tại {document.latestVersion}</Badge>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {document.kind.toUpperCase()} · {document.authorName ?? "Không rõ người nhập"} ·
        cập nhật {new Date(document.updatedAt).toLocaleString("vi-VN")}
      </p>

      <div className="mt-7 space-y-4">
        {document.versions.map((version) => (
          <details
            key={version.id}
            open={
              Number.isFinite(requestedVersion)
                ? requestedVersion === version.version
                : version.version === document.latestVersion
            }
            className="rounded-lg border bg-card"
          >
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
              Bản {version.version} · {version.chunkCount} đoạn nguồn · {version.itemCount} tri thức · {new Date(version.createdAt).toLocaleString("vi-VN")}
            </summary>
            <div className="border-t px-4 py-4">
              <div className="mb-3 text-xs text-muted-foreground">
                {version.originalFilename ?? "Văn bản trực tiếp"} · {version.extractionMethod} · {Math.ceil(version.byteSize / 1024)} KB
              </div>
              <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-md bg-muted p-4 text-xs leading-relaxed">
                {version.extractedText}
              </pre>
            </div>
          </details>
        ))}
      </div>
    </main>
  );
}
