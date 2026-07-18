"use client";

import { useState } from "react";
import { Mail, RefreshCw, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";

// Cấu trúc khớp Proposal ở server (src/lib/connectors/sync.ts).
type ProposalItem = {
  type: string;
  title: string;
  body: string;
};
type Proposal = {
  externalId: string;
  contentHash: string;
  contextLabel: string | null;
  timestamp: string;
  sourceLink: string;
  author: {
    rawHandle: string;
    userId: string | null;
    method: "email" | "alias" | "name" | "unresolved";
  };
  items: ProposalItem[];
};

const METHOD_LABEL: Record<Proposal["author"]["method"], string> = {
  email: "khớp email",
  alias: "khớp biệt danh",
  name: "khớp tên",
  unresolved: "CHƯA khớp — cần kiểm tra",
};

export function GmailPanel({ connected }: { connected: boolean }) {
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);

  async function handleSync() {
    setSyncing(true);
    setError(null);
    setInfo(null);
    setProposals(null);
    try {
      const res = await fetch("/api/connectors/gmail/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi đồng bộ");
      const list: Proposal[] = data.proposals ?? [];
      setProposals(list);
      // Mặc định chọn cái ĐÃ khớp tác giả; cái chưa khớp để user tự bật.
      setSelected(list.map((p) => p.author.method !== "unresolved"));
      setInfo(
        `Lấy ${data.fetched} email · sau khử trùng ${data.newAfterDbCheck} mới · ${list.length} có tri thức.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi đồng bộ");
    } finally {
      setSyncing(false);
    }
  }

  async function handleCommit() {
    if (!proposals) return;
    const chosen = proposals.filter((_, i) => selected[i]);
    if (chosen.length === 0) {
      setError("Chưa chọn đề xuất nào để lưu.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/connectors/gmail/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposals: chosen }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lỗi lưu");
      setInfo(`Đã lưu ${data.saved} tri thức từ Gmail vào kho.`);
      setProposals(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi lưu");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border p-4">
      <PanelHeader
        connected={connected}
        syncing={syncing}
        onSync={handleSync}
      />
      {error && (
        <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {info && (
        <p className="mt-3 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          {info}
        </p>
      )}
      {proposals && proposals.length > 0 && (
        <ProposalList
          proposals={proposals}
          selected={selected}
          setSelected={setSelected}
          saving={saving}
          onCommit={handleCommit}
        />
      )}
      {proposals && proposals.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Không có email mới nào chứa tri thức.
        </p>
      )}
    </div>
  );
}

function PanelHeader(props: {
  connected: boolean;
  syncing: boolean;
  onSync: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Mail className="h-5 w-5 text-muted-foreground" />
        <div>
          <p className="text-sm font-medium">Kết nối Gmail</p>
          <p className="text-xs text-muted-foreground">
            Hút email liên quan thành viên tổ chức (from/to) hoặc có nhãn AIV
            → bóc tri thức → bạn duyệt.
          </p>
        </div>
      </div>
      {props.connected ? (
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs text-green-700">
            <CheckCircle2 className="h-4 w-4" /> Đã kết nối
          </span>
          <Button onClick={props.onSync} disabled={props.syncing} size="sm">
            {props.syncing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Đồng bộ
          </Button>
        </div>
      ) : (
        <Button asChild size="sm">
          <a href="/api/connectors/gmail/connect">Kết nối Gmail</a>
        </Button>
      )}
    </div>
  );
}

function ProposalList(props: {
  proposals: Proposal[];
  selected: boolean[];
  setSelected: (v: boolean[]) => void;
  saving: boolean;
  onCommit: () => void;
}) {
  const { proposals, selected, setSelected } = props;
  const count = selected.filter(Boolean).length;

  function toggle(i: number) {
    const next = [...selected];
    next[i] = !next[i];
    setSelected(next);
  }

  return (
    <div className="mt-4 space-y-3">
      {proposals.map((p, i) => (
        <div key={p.externalId} className="rounded-md border p-3">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={selected[i] ?? false}
              onChange={() => toggle(i)}
              className="mt-1"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium">
                  {p.contextLabel ?? "(no subject)"}
                </span>
                <AuthorBadge method={p.author.method} handle={p.author.rawHandle} />
                <span className="text-muted-foreground">
                  {new Date(p.timestamp).toLocaleString("vi-VN")}
                </span>
              </div>
              <ul className="mt-2 space-y-1">
                {p.items.map((it, k) => (
                  <li key={k} className="text-sm">
                    <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                      {it.type}
                    </span>{" "}
                    {it.title}
                  </li>
                ))}
              </ul>
            </div>
          </label>
        </div>
      ))}
      <Button onClick={props.onCommit} disabled={props.saving || count === 0}>
        {props.saving ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : null}
        Lưu {count} đề xuất đã chọn
      </Button>
    </div>
  );
}

function AuthorBadge(props: {
  method: Proposal["author"]["method"];
  handle: string;
}) {
  const warn = props.method === "unresolved";
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[11px] ${
        warn ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"
      }`}
      title={props.handle}
    >
      {props.handle} · {METHOD_LABEL[props.method]}
    </span>
  );
}
