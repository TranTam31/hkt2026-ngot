"use client";

import { useActionState } from "react";
import {
  resolvePersonAction,
  markExternalAction,
  type ResolveActionState,
} from "@/lib/resolve/actions";
import type { UnresolvedPerson, UserOption } from "@/lib/db/queries";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { typeColor } from "@/lib/types";

const REL: Record<string, string> = {
  owner: "phụ trách",
  raised_by: "nêu ra",
  mentioned: "được nhắc",
};

export function ResolveRow({
  person,
  users,
}: {
  person: UnresolvedPerson;
  users: UserOption[];
}) {
  const [state, action, pending] = useActionState<ResolveActionState, FormData>(
    resolvePersonAction,
    null,
  );
  const [extState, extAction, extPending] = useActionState<
    ResolveActionState,
    FormData
  >(markExternalAction, null);

  // Trùng tên → ưu tiên gợi ý các ứng viên lên đầu.
  const candidates = person.candidateIds;
  const suggested = users.filter((u) => candidates.includes(u.id));
  const rest = users.filter((u) => !candidates.includes(u.id));

  if (state?.ok || extState?.ok) {
    return (
      <div className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
        “{person.rawName}” · {state?.ok ?? extState?.ok}
      </div>
    );
  }

  return (
    <form action={action} className="rounded-lg border p-4">
      <input type="hidden" name="personId" value={person.id} />
      <input type="hidden" name="rawName" value={person.rawName} />

      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-sm text-amber-800">
          “{person.rawName}”
        </span>
        <span className="text-xs text-muted-foreground">
          {REL[person.relation] ?? person.relation}
        </span>
        {person.ambiguous ? (
          <Badge className="bg-amber-100 text-amber-800">trùng tên</Badge>
        ) : (
          <Badge className="bg-slate-100 text-slate-700">ngoài danh bạ</Badge>
        )}
      </div>

      <div className="mt-2 flex items-center gap-2 text-sm">
        <Badge className={typeColor(person.itemType)}>{person.itemType}</Badge>
        <span className="text-muted-foreground">{person.itemTitle}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <div className="mb-1 text-muted-foreground">Gán cho</div>
          <select
            name="userId"
            defaultValue={suggested[0]?.id ?? ""}
            className="border-input bg-background rounded-md border px-3 py-2 text-sm"
          >
            <option value="">— chọn người —</option>
            {suggested.length > 0 && (
              <optgroup label="Gợi ý (trùng tên)">
                {suggested.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                    {u.teamName ? ` · ${u.teamName}` : ""}
                    {u.active ? "" : " (đã rời)"}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Tất cả thành viên">
              {rest.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.teamName ? ` · ${u.teamName}` : ""}
                  {u.active ? "" : " (đã rời)"}
                </option>
              ))}
            </optgroup>
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="learnAlias" defaultChecked />
          <span>
            Học tên gọi này{" "}
            <span className="text-muted-foreground">(lần sau tự nhận)</span>
          </span>
        </label>

        <Button type="submit" disabled={pending}>
          {pending ? "Đang gán..." : "Gán"}
        </Button>
      </div>

      {state?.error && (
        <div className="mt-2 text-sm text-red-600">{state.error}</div>
      )}

      <div className="mt-3 border-t pt-3 text-sm">
        <span className="text-muted-foreground">
          Không phải thành viên trong tổ chức?{" "}
        </span>
        <button
          type="submit"
          formAction={extAction}
          disabled={extPending}
          className="font-medium text-slate-600 underline hover:text-slate-900"
        >
          {extPending ? "Đang lưu..." : "Đánh dấu người ngoài tổ chức"}
        </button>
        <p className="mt-1 text-xs text-muted-foreground">
          Ví dụ: nhân viên vendor, khách mời. Hệ thống giữ tên nhưng không gán
          vào ai nội bộ.
        </p>
      </div>
    </form>
  );
}
