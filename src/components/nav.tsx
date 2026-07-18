import Link from "next/link";
import { Plus } from "lucide-react";
import { logoutAction } from "@/lib/auth/actions";
import type { CurrentUser } from "@/lib/auth/session";

export function Nav({ user }: { user: CurrentUser | null }) {
  // Chưa đăng nhập → không hiện nav (trang login/register tự đứng riêng).
  if (!user) return null;

  return (
    <header className="border-b">
      <nav className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3 text-sm">
        <Link href="/ask" className="font-semibold">
          Work Pulse
        </Link>

        <div className="ml-auto flex items-center gap-3">
          {/* Capture là tính năng phụ → chỉ là 1 nút bên phải, cạnh thông tin user. */}
          <Link
            href="/capture"
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Plus className="h-4 w-4" />
            Thêm dữ liệu
          </Link>

          <span className="text-muted-foreground text-xs">
            <span className="font-medium text-foreground">{user.name}</span>
            {user.teamName && <span> · {user.teamName}</span>}
          </span>
          <form action={logoutAction}>
            <button
              type="submit"
              className="rounded-md px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Đăng xuất
            </button>
          </form>
        </div>
      </nav>
    </header>
  );
}
