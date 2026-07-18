import {
  getItemsByType,
  countByType,
  getItemsForUser,
} from "@/lib/db/queries";
import { scoreBlockers } from "@/lib/surface/blocker-radar";
import { getChangesSince } from "@/lib/surface/catch-up";
import { BlockerRadar } from "@/components/blocker-radar";
import { CatchUpPanel } from "@/components/catch-up";
import { KnowledgeCard } from "@/components/knowledge-card";
import { MyView } from "@/components/my-view";
import { DashboardTabs } from "@/components/dashboard-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { typeColor } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { getCurrentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

function Stat({ label, value, type }: { label: string; value: number; type?: string }) {
  return (
    <Card>
      <CardContent className="py-4">
        <div className="text-2xl font-bold">{value}</div>
        <div className="mt-1">
          {type ? (
            <Badge className={typeColor(type)}>{label}</Badge>
          ) : (
            <span className="text-sm text-muted-foreground">{label}</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ since?: string; view?: string }>;
}) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const { since, view: viewParam } = await searchParams;
  const view: "mine" | "org" = viewParam === "org" ? "org" : "mine";
  const sinceDays = [7, 30, 90].includes(Number(since)) ? Number(since) : 7;

  // Tab "Của tôi": chỉ cần item của user.
  if (view === "mine") {
    const myItems = await getItemsForUser(me.id);
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground mt-1">
          Xin chào <b>{me.name}</b> — đây là việc và tri thức liên quan tới bạn.
        </p>
        <DashboardTabs view={view} />
        <div className="mt-8">
          <MyView items={myItems} name={me.name} />
        </div>
      </main>
    );
  }

  // Tab "Toàn tổ chức": bức tranh chung.
  const [decisions, radar, catchUp, counts] = await Promise.all([
    getItemsByType("decision", 10),
    scoreBlockers(),
    getChangesSince(sinceDays),
    countByType(),
  ]);

  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
      <p className="text-muted-foreground mt-1">
        Bộ nhớ tổ chức — tổng hợp từ tri thức có cấu trúc.
      </p>
      <DashboardTabs view={view} />

      {total === 0 ? (
        <div className="mt-8 rounded-md border border-dashed px-6 py-12 text-center text-muted-foreground">
          Chưa có dữ liệu. Vào{" "}
          <a href="/capture" className="underline">
            /capture
          </a>{" "}
          để nạp tri thức đầu tiên.
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Tổng" value={total} />
            <Stat label="decision" value={counts.decision ?? 0} type="decision" />
            <Stat
              label="blocker"
              value={counts.blocker ?? 0}
              type="blocker"
            />
            <Stat label="risk" value={counts.risk ?? 0} type="risk" />
          </div>

          <div className="mt-10">
            <BlockerRadar blockers={radar} />
          </div>

          <div className="mt-10">
            <CatchUpPanel data={catchUp} />
          </div>

          <section className="mt-10">
            <h2 className="mb-3 text-lg font-semibold">
              📌 Quyết định gần đây
            </h2>
            {decisions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa có quyết định nào.
              </p>
            ) : (
              <div className="space-y-3">
                {decisions.map((d) => (
                  <KnowledgeCard key={d.id} item={d} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
