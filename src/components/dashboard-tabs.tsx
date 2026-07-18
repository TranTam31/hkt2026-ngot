import Link from "next/link";

export function DashboardTabs({ view }: { view: "mine" | "org" }) {
  const base =
    "rounded-md px-4 py-1.5 text-sm font-medium transition-colors";
  const on = "bg-foreground text-background";
  const off = "text-muted-foreground hover:bg-muted";

  return (
    <div className="mt-4 inline-flex gap-1 rounded-lg border p-1">
      <Link
        href="/dashboard?view=mine"
        className={`${base} ${view === "mine" ? on : off}`}
      >
        Của tôi
      </Link>
      <Link
        href="/dashboard?view=org"
        className={`${base} ${view === "org" ? on : off}`}
      >
        Toàn tổ chức
      </Link>
    </div>
  );
}
