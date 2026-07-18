import Link from "next/link";
import { logoutAction } from "@/lib/auth/actions";
import type { CurrentUser } from "@/lib/auth/session";

const LINKS = [
  { href: "/capture", label: "Kế hoạch" },
  { href: "/documents", label: "Tài liệu" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/decisions", label: "Quyết định" },
  { href: "/resolve", label: "Gán danh tính" },
  { href: "/ask", label: "Hỏi đáp" },
];

export function Nav({ user }: { user: CurrentUser | null }) {
  // Chưa đăng nhập → không hiện nav (trang login/register tự đứng riêng).
  if (!user) return null;

  return (
    <header className="border-b">
      <nav className="mx-auto flex max-w-5xl items-center gap-1 px-6 py-3 text-sm">
        <Link href="/dashboard" className="mr-4 font-semibold">
          Work Pulse
        </Link>
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="rounded-md px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {l.label}
          </Link>
        ))}

        <div className="ml-auto flex items-center gap-3">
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
