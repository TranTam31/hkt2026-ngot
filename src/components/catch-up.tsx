import { Badge } from "@/components/ui/badge";
import { fmtDate } from "@/lib/types";
import type { CatchUp, ChangeItem } from "@/lib/surface/catch-up";

const RANGES = [
  { days: 7, label: "7 ngày" },
  { days: 30, label: "30 ngày" },
  { days: 90, label: "3 tháng" },
];

function Line({ c, verb }: { c: ChangeItem; verb: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
      <span className="text-muted-foreground">{verb}</span>
      <span className="font-medium">{c.title}</span>
      {c.supersededTitle && (
        <span className="text-xs text-purple-700">
          (thay thế: “{c.supersededTitle}”)
        </span>
      )}
      {c.authorName && (
        <span className="text-xs text-muted-foreground">
          — {c.authorName}
          {c.authorActive === false && (
            <span className="ml-1 text-amber-700">(đã rời)</span>
          )}
        </span>
      )}
      <span className="ml-auto text-xs text-muted-foreground">
        {fmtDate(c.createdAt)}
      </span>
    </li>
  );
}

export function CatchUpPanel({ data }: { data: CatchUp }) {
  const empty =
    data.newDecisions.length === 0 &&
    data.newBlockers.length === 0 &&
    data.resolvedBlockers.length === 0 &&
    data.superseded.length === 0 &&
    data.otherCount === 0;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">🕘 Có gì mới</h2>
        <span className="text-sm text-muted-foreground">
          — bức tranh chung, tự dựng lại từ dữ liệu
        </span>
        <div className="ml-auto flex gap-1">
          {RANGES.map((r) => (
            <a
              key={r.days}
              href={`/dashboard?since=${r.days}`}
              className={`rounded-full px-3 py-1 text-xs ring-1 ${
                data.sinceDays === r.days
                  ? "bg-slate-900 text-white ring-slate-900"
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              {r.label}
            </a>
          ))}
        </div>
      </div>

      {empty ? (
        <p className="text-sm text-muted-foreground">
          Không có thay đổi trong {data.sinceDays} ngày qua.
        </p>
      ) : (
        <div className="space-y-4 rounded-md border px-4 py-3">
          {data.superseded.length > 0 && (
            <ul className="space-y-1">
              {data.superseded.map((c) => (
                <Line key={c.id} c={c} verb="🔁 Đổi quyết định:" />
              ))}
            </ul>
          )}
          {data.newDecisions.length > 0 && (
            <ul className="space-y-1">
              {data.newDecisions.map((c) => (
                <Line key={c.id} c={c} verb="✅ Quyết định mới:" />
              ))}
            </ul>
          )}
          {data.newBlockers.length > 0 && (
            <ul className="space-y-1">
              {data.newBlockers.map((c) => (
                <Line key={c.id} c={c} verb="🚧 Blocker mới:" />
              ))}
            </ul>
          )}
          {data.resolvedBlockers.length > 0 && (
            <ul className="space-y-1">
              {data.resolvedBlockers.map((c) => (
                <Line key={c.id} c={c} verb="🎉 Đã gỡ blocker:" />
              ))}
            </ul>
          )}
          {data.otherCount > 0 && (
            <p className="text-xs text-muted-foreground">
              + {data.otherCount} cập nhật trạng thái / việc khác.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
