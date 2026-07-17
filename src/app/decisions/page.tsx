import { getItemsByType } from "@/lib/db/queries";
import { KnowledgeCard } from "@/components/knowledge-card";

export const dynamic = "force-dynamic";

export default async function DecisionsPage() {
  const decisions = await getItemsByType("decision", 100);

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Nhật ký quyết định</h1>
      <p className="text-muted-foreground mt-1">
        Mọi quyết định của tổ chức — kèm lý do, người quyết, và nguồn gốc.
      </p>

      {decisions.length === 0 ? (
        <div className="mt-8 rounded-md border border-dashed px-6 py-12 text-center text-muted-foreground">
          Chưa có quyết định nào. Vào{" "}
          <a href="/capture" className="underline">
            /capture
          </a>{" "}
          để nạp dữ liệu.
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {decisions.map((d) => (
            <KnowledgeCard key={d.id} item={d} />
          ))}
        </div>
      )}
    </main>
  );
}
