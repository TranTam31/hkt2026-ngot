import Link from "next/link";

const LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/capture", label: "Capture" },
  { href: "/knowledge", label: "Tri thức chuẩn" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/decisions", label: "Quyết định" },
  { href: "/ask", label: "Hỏi đáp" },
];

export function Nav() {
  return (
    <header className="border-b">
      <nav className="mx-auto flex max-w-5xl items-center gap-1 overflow-x-auto px-6 py-3 text-sm">
        <Link href="/" className="mr-4 font-semibold">
          OrgMemory
        </Link>
        {LINKS.slice(1).map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="shrink-0 rounded-md px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
