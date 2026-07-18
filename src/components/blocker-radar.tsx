import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { fmtDate } from "@/lib/types";
import type { RadarBlocker } from "@/lib/surface/blocker-radar";

const LEVEL_STYLE: Record<
  RadarBlocker["level"],
  { dot: string; label: string; ring: string }
> = {
  critical: {
    dot: "bg-red-500",
    label: "Nguy cấp",
    ring: "border-red-300 bg-red-50",
  },
  warning: {
    dot: "bg-amber-500",
    label: "Cần chú ý",
    ring: "border-amber-300 bg-amber-50",
  },
  normal: {
    dot: "bg-slate-400",
    label: "Đã gỡ / bình thường",
    ring: "border-slate-200 bg-white",
  },
};

function RadarRow({ b }: { b: RadarBlocker }) {
  const s = LEVEL_STYLE[b.level];
  return (
    <div className={`rounded-md border px-4 py-3 ${s.ring}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} aria-hidden />
        <span className="font-medium">{b.item.title}</span>
        <Badge variant="outline" className="ml-auto text-xs">
          {fmtDate(b.item.createdAt)}
        </Badge>
      </div>

      {b.reasons.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {b.reasons.map((r, i) => (
            <span
              key={i}
              className="rounded-full bg-white/70 px-2 py-0.5 text-xs text-slate-700 ring-1 ring-slate-200"
            >
              {r}
            </span>
          ))}
        </div>
      )}

      {b.item.attributes?.cause != null && (
        <p className="mt-2 text-xs text-muted-foreground">
          Nguyên nhân: {String(b.item.attributes.cause)}
        </p>
      )}
    </div>
  );
}

export function BlockerRadar({ blockers }: { blockers: RadarBlocker[] }) {
  const critical = blockers.filter((b) => b.level === "critical");
  const warning = blockers.filter((b) => b.level === "warning");
  const rest = blockers.filter((b) => b.level === "normal");

  return (
    <section>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-lg font-semibold">📡 Blocker Radar</h2>
        <span className="text-sm text-muted-foreground">
          — tự động nổi bật việc đang kẹt, không cần ai hỏi
        </span>
      </div>

      {blockers.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Không có blocker nào. 🎉
        </p>
      ) : (
        <div className="space-y-2">
          {critical.map((b) => (
            <RadarRow key={b.item.id} b={b} />
          ))}
          {warning.map((b) => (
            <RadarRow key={b.item.id} b={b} />
          ))}
          {rest.map((b) => (
            <RadarRow key={b.item.id} b={b} />
          ))}
        </div>
      )}
    </section>
  );
}
