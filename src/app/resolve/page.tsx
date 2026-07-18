import { getUnresolvedPeople, getAllUsers } from "@/lib/db/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { ResolveRow } from "./resolve-row";

export const dynamic = "force-dynamic";

export default async function ResolvePage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const [queue, users] = await Promise.all([
    getUnresolvedPeople(),
    getAllUsers(),
  ]);

  const ambiguous = queue.filter((p) => p.ambiguous);
  const strangers = queue.filter((p) => !p.ambiguous);

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-bold tracking-tight">Gán danh tính</h1>
      <p className="text-muted-foreground mt-1">
        Những tên mà hệ thống <b>chưa chắc</b> là ai — thay vì đoán bừa, nó hỏi
        bạn. Gán đúng người, hệ thống sẽ <b>học</b> để lần sau tự nhận.
      </p>

      {queue.length === 0 ? (
        <div className="mt-8 rounded-md border border-dashed px-6 py-12 text-center text-muted-foreground">
          🎉 Không còn tên nào mơ hồ. Mọi người đã được gán đúng.
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          <section>
            <h2 className="mb-1 text-lg font-semibold">
              ⚠️ Trùng tên ({ambiguous.length})
            </h2>
            <p className="mb-3 text-sm text-muted-foreground">
              Có nhiều thành viên cùng tên/biệt danh — hệ thống không dám chọn hộ.
            </p>
            {ambiguous.length === 0 ? (
              <p className="text-sm text-muted-foreground">Không có.</p>
            ) : (
              <div className="space-y-3">
                {ambiguous.map((p) => (
                  <ResolveRow key={p.id} person={p} users={users} />
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-1 text-lg font-semibold">
              👤 Ngoài danh bạ ({strangers.length})
            </h2>
            <p className="mb-3 text-sm text-muted-foreground">
              Tên không khớp thành viên nào — chọn đúng người (hoặc bỏ qua nếu là
              người ngoài).
            </p>
            {strangers.length === 0 ? (
              <p className="text-sm text-muted-foreground">Không có.</p>
            ) : (
              <div className="space-y-3">
                {strangers.map((p) => (
                  <ResolveRow key={p.id} person={p} users={users} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
