import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { typeColor, fmtDate } from "@/lib/types";
import type { ItemRow } from "@/lib/db/queries";

export function KnowledgeCard({
  item,
  roleBadge,
}: {
  item: ItemRow;
  roleBadge?: React.ReactNode;
}) {
  const attrKeys = Object.keys(item.attributes);
  return (
    <Card className="gap-3">
      <CardHeader className="pb-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={typeColor(item.type)}>{item.type}</Badge>
          <CardTitle className="text-base">{item.title}</CardTitle>
          {roleBadge && (
            <span className="group relative ml-auto inline-flex">
              <Badge
                variant="outline"
                className="cursor-help text-xs text-muted-foreground"
              >
                {roleBadge}
              </Badge>
              <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
                Vai trò
              </span>
            </span>
          )}
          {item.teamName && (
            <Badge variant="outline" className="text-xs">
              {item.teamName}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {item.body && <p>{item.body}</p>}

        {attrKeys.length > 0 && (
          <div className="rounded-md bg-muted px-3 py-2 font-mono text-xs">
            {attrKeys.map((k) => (
              <div key={k}>
                <span className="text-muted-foreground">{k}:</span>{" "}
                {String(item.attributes[k])}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {item.authorName ? (
              <>
                Đóng góp bởi{" "}
                <span className="font-medium">{item.authorName}</span>
                {item.authorActive === false && (
                  <span className="ml-1 text-amber-700">(đã rời tổ chức)</span>
                )}
              </>
            ) : (
              "Người đóng góp: không rõ"
            )}
          </span>
          <span>{fmtDate(item.createdAt)}</span>
        </div>

        {item.sourceText && (
          <details className="text-muted-foreground">
            <summary className="cursor-pointer text-xs">Nguồn gốc</summary>
            <p className="mt-1 border-l-2 pl-3 text-xs italic">
              {item.sourceText}
            </p>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
