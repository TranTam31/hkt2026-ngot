import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { PlanReviewUI } from "./plan-ui";

export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <main className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Rà tác động trước khi chốt</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Mô tả việc bạn định làm. Hệ thống đối chiếu với bộ nhớ tổ chức (blocker
          đang mở, quyết định, việc của người khác…) và cảnh báo trước khi bạn cam kết.
        </p>
      </div>
      <PlanReviewUI actorName={user.name} />
    </main>
  );
}
