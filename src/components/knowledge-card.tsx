import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { typeColor, fmtDate } from "@/lib/types";
import type { ItemRow } from "@/lib/db/queries";
import { isCanonicalKnowledge } from "@/lib/knowledge/metadata";

const PRESENTED_ATTRIBUTE_KEYS = new Set([
  "knowledge_origin",
  "authority_status",
  "verification_status",
  "publication_status",
  "verified_by",
  "verified_at",
  "canonical_version",
  "source_title",
  "domain",
  "effective_date",
  "tags",
  "truth_status",
  "curation_approval_id",
]);

export function KnowledgeCard({ item }: { item: ItemRow }) {
  const attrKeys = Object.keys(item.attributes).filter(
    (key) => !PRESENTED_ATTRIBUTE_KEYS.has(key),
  );
  const truthStatus =
    typeof item.attributes.truth_status === "string"
      ? item.attributes.truth_status
      : null;
  const canonical = isCanonicalKnowledge(item.attributes);
  const domain =
    typeof item.attributes.domain === "string" ? item.attributes.domain : null;
  const effectiveDate =
    typeof item.attributes.effective_date === "string"
      ? item.attributes.effective_date
      : null;
  const verifiedAt =
    typeof item.attributes.verified_at === "string"
      ? item.attributes.verified_at
      : null;
  const sourceTitle =
    typeof item.attributes.source_title === "string"
      ? item.attributes.source_title
      : null;
  const version =
    typeof item.attributes.canonical_version === "number"
      ? item.attributes.canonical_version
      : null;
  const tags = Array.isArray(item.attributes.tags)
    ? item.attributes.tags.filter((tag): tag is string => typeof tag === "string")
    : [];
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={typeColor(item.type)}>{item.type}</Badge>
          {canonical && (
            <Badge className="bg-emerald-100 text-emerald-800">
              ✓ Tri thức chuẩn{version ? ` · v${version}` : ""}
            </Badge>
          )}
          <CardTitle className="text-base">{item.title}</CardTitle>
          {item.teamName && (
            <Badge variant="outline" className="ml-auto text-xs">
              {item.teamName}
            </Badge>
          )}
          {truthStatus && <Badge variant="outline">{truthStatus}</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {item.body && <p>{item.body}</p>}

        {canonical && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            {sourceTitle && <span>Nguồn: <strong>{sourceTitle}</strong></span>}
            {domain && <span>Lĩnh vực: <strong>{domain}</strong></span>}
            {effectiveDate && <span>Hiệu lực: <strong>{fmtDate(effectiveDate)}</strong></span>}
            {verifiedAt && <span>Xác nhận: <strong>{fmtDate(verifiedAt)}</strong></span>}
          </div>
        )}

        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <Badge key={tag} variant="outline">#{tag}</Badge>
            ))}
          </div>
        )}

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
            {item.sourceLink && (
              <p className="mt-2 break-all text-xs not-italic">
                Tài liệu: {" "}
                {/^https?:\/\//i.test(item.sourceLink) ? (
                  <a
                    href={item.sourceLink}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {item.sourceLink}
                  </a>
                ) : (
                  <code>{item.sourceLink}</code>
                )}
              </p>
            )}
          </details>
        )}
      </CardContent>
    </Card>
  );
}
