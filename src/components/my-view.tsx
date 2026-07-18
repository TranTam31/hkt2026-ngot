import type { MyItemRow } from "@/lib/db/queries";
import { KnowledgeCard } from "@/components/knowledge-card";

const REL_LABEL: Record<string, string> = {
  owner: "phụ trách",
  raised_by: "nêu ra",
  mentioned: "được nhắc",
};

function relBadges(rels: string[]) {
  return rels.map((r) => REL_LABEL[r] ?? r).join(" · ");
}

export function MyView({ items, name }: { items: MyItemRow[]; name: string }) {
  if (items.length === 0) {
    return (
      <div className="rounded-md border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
        Chưa có việc hay tri thức nào gắn với <b>{name}</b>. Khi có người giao
        việc hoặc nhắc tên bạn trong chat, nó sẽ hiện ở đây.
      </div>
    );
  }

  // Việc cần xử lý: là owner của action_item/blocker chưa gỡ.
  const todo = items.filter(
    (i) =>
      i.myRelations.includes("owner") &&
      (i.type === "action_item" || i.type === "blocker") &&
      i.attributes?.resolved !== true,
  );
  const todoIds = new Set(todo.map((i) => i.id));
  const others = items.filter((i) => !todoIds.has(i.id));

  return (
    <div className="space-y-10">
      <section>
        <h2 className="mb-1 text-lg font-semibold">🎯 Việc cần bạn xử lý</h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Action item &amp; blocker bạn đang phụ trách, chưa xong.
        </p>
        {todo.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Không có việc nào đang chờ bạn. 🎉
          </p>
        ) : (
          <div className="space-y-3">
            {todo.map((i) => (
              <KnowledgeCard key={i.id} item={i} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-lg font-semibold">
          👤 Tri thức liên quan tới bạn
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">
          Những mẩu tri thức khác có nhắc tới bạn (được nhắc, nêu ra, hoặc bạn
          phụ trách nhưng không phải việc cần làm).
        </p>
        {others.length === 0 ? (
          <p className="text-sm text-muted-foreground">Không có gì thêm.</p>
        ) : (
          <div className="space-y-3">
            {others.map((i) => (
              <KnowledgeCard
                key={i.id}
                item={i}
                roleBadge={relBadges(i.myRelations)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
