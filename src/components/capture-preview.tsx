"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { typeColor } from "@/lib/types";
import type { ReconciledItem, Verdict } from "@/lib/extraction/reconcile";

const VERDICT_META: Record<
  Verdict,
  { label: string; className: string; icon: string }
> = {
  new: { label: "Mới", className: "bg-green-100 text-green-800", icon: "✨" },
  duplicate: {
    label: "Trùng lặp",
    className: "bg-slate-200 text-slate-700",
    icon: "♻️",
  },
  supersedes: {
    label: "Thay thế / Mâu thuẫn",
    className: "bg-red-100 text-red-800",
    icon: "⚠️",
  },
  relates_to: {
    label: "Liên quan",
    className: "bg-amber-100 text-amber-800",
    icon: "🔗",
  },
};

function formatAttribute(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function CapturePreview({
  entry,
  selected,
  onToggle,
}: {
  entry: ReconciledItem;
  selected: boolean;
  onToggle: (v: boolean) => void;
}) {
  const { item, verdict, rationale, related } = entry;
  const vm = VERDICT_META[verdict];

  return (
    <Card className={selected ? "" : "opacity-60"}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="checkbox"
            checked={selected}
            onChange={(e) => onToggle(e.target.checked)}
            className="h-4 w-4"
            aria-label="Chọn lưu item này"
          />
          <Badge className={typeColor(item.type)}>{item.type}</Badge>
          <CardTitle className="text-base">{item.title}</CardTitle>
          <Badge className={`ml-auto ${vm.className}`}>
            {vm.icon} {vm.label}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {item.body && <p>{item.body}</p>}

        {/* Cảnh báo đối chiếu với kho tri thức */}
        {verdict !== "new" && (
          <div
            className={`rounded-md px-3 py-2 text-xs ${
              verdict === "supersedes"
                ? "bg-red-50 text-red-800"
                : "bg-amber-50 text-amber-800"
            }`}
          >
            <div className="font-medium">{vm.icon} {rationale}</div>
            {related.length > 0 && (
              <div className="mt-2 space-y-1">
                {related.map((r) => (
                  <div key={r.id} className="border-l-2 border-current/30 pl-2">
                    <span className="font-medium">{r.title}</span>{" "}
                    <span className="opacity-70">({r.type})</span>
                    {r.authorName && (
                      <span className="opacity-70">
                        {" "}
                        — {r.authorName}
                        {r.authorActive === false && " (đã rời tổ chức)"}
                      </span>
                    )}
                    <div className="italic opacity-70">“{r.sourceText}”</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {Object.keys(item.attributes).length > 0 && (
          <div className="rounded-md bg-muted px-3 py-2 font-mono text-xs">
            {Object.entries(item.attributes).map(([k, v]) => (
              <div key={k}>
                <span className="text-muted-foreground">{k}:</span>{" "}
                {formatAttribute(v)}
              </div>
            ))}
          </div>
        )}

        {item.people.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {item.people.map((p, j) => (
              <Badge
                key={j}
                variant={p.resolved ? "secondary" : "outline"}
                className={p.resolved ? "" : "border-dashed text-amber-700"}
              >
                {p.relation}: {p.raw_name}
                {p.resolved ? " ✓" : " (chưa resolve)"}
              </Badge>
            ))}
          </div>
        )}

        <details className="text-muted-foreground">
          <summary className="cursor-pointer text-xs">Nguồn gốc</summary>
          <p className="mt-1 border-l-2 pl-3 text-xs italic">
            {item.source_span}
          </p>
        </details>
      </CardContent>
    </Card>
  );
}
