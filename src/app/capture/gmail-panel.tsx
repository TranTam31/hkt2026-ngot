"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, RefreshCw, Loader2, CheckCircle2, Unplug, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";

type GmailStatus = {
  connected: boolean;
  account: string | null;
  lastSyncedAt: string | null;
};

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

const FLASH_MSG: Record<string, { text: string; ok: boolean }> = {
  connected: { text: "Đã kết nối Gmail thành công.", ok: true },
  denied: { text: "Bạn đã từ chối cấp quyền Gmail.", ok: false },
  error: { text: "Kết nối Gmail thất bại. Vui lòng thử lại.", ok: false },
};

export function GmailPanel({
  status,
  flash,
}: {
  status: GmailStatus;
  flash: string | null;
}) {
  const router = useRouter();
  const flashMsg = flash ? FLASH_MSG[flash] : null;
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [selected, setSelected] = useState<boolean[]>([]);

  async function handleDisconnect() {
    if (!confirm("Ngắt kết nối Gmail? Toàn bộ token sẽ bị xóa, phải kết nối lại."))
      return;
    setDisconnecting(true);
    setError(null);
    try {
      const res = await fetch("/api/connectors/gmail/disconnect", {
        method: "POST",
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error ?? "Lỗi ngắt kết nối");
      }
      setProposals(null);
      setInfo(null);
      router.refresh(); // cập nhật trạng thái (server component)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lỗi ngắt kết nối");
    } finally {
      setDisconnecting(false);
    }
  }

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
      router.refresh(); // cập nhật "lần đồng bộ gần nhất"
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Lỗi đồng bộ";
      setError(msg);
      // Nếu server tự ngắt (token bị revoke) → cập nhật UI về trạng thái chưa kết nối.
      if (msg.includes("ngắt kết nối") || msg.includes("hết hiệu lực")) {
        setProposals(null);
        router.refresh();
      }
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
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <PanelHeader
        status={status}
        syncing={syncing}
        disconnecting={disconnecting}
        onSync={handleSync}
        onDisconnect={handleDisconnect}
      />
      {flashMsg && (
        <p
          className={`mt-3 rounded-md px-3 py-2 text-sm ${
            flashMsg.ok
              ? "bg-green-50 text-green-700"
              : "bg-red-50 text-red-700"
          }`}
        >
          {flashMsg.text}
        </p>
      )}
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
  status: GmailStatus;
  syncing: boolean;
  disconnecting: boolean;
  onSync: () => void;
  onDisconnect: () => void;
}) {
  const { status } = props;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted">
          <Mail className="h-5 w-5 text-muted-foreground" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium">Kết nối Gmail</p>
            {status.connected && (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-medium text-green-700">
                <CheckCircle2 className="h-3 w-3" /> Đã kết nối
              </span>
            )}
          </div>
          {status.connected ? (
            <div className="mt-0.5 space-y-0.5">
              <p className="text-xs text-muted-foreground">
                Tài khoản:{" "}
                <span className="font-medium text-foreground">
                  {status.account}
                </span>
              </p>
              <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" />
                {status.lastSyncedAt
                  ? `Đồng bộ gần nhất: ${fmtWhen(status.lastSyncedAt)}`
                  : "Chưa đồng bộ lần nào"}
              </p>
            </div>
          ) : (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Hút email liên quan thành viên tổ chức (from/to) hoặc có nhãn
              AIV → bóc tri thức → bạn duyệt.
            </p>
          )}
        </div>
      </div>

      {status.connected ? (
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={props.onDisconnect}
            disabled={props.disconnecting || props.syncing}
            title="Ngắt kết nối hoàn toàn"
          >
            {props.disconnecting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Unplug className="h-4 w-4" />
            )}
            Ngắt
          </Button>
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

// "18/07 14:30" hoặc "vừa xong" / "5 phút trước" cho gần đây.
function fmtWhen(iso: string): string {
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "vừa xong";
  if (mins < 60) return `${mins} phút trước`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} giờ trước`;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm} ${hh}:${mi}`;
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
