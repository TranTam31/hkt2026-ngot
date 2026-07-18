/**
 * Gmail connector — lấy email (theo label) về, chuẩn hoá thành RawEvent.
 *
 * Incremental: dùng Gmail query `after:` theo timestamp cursor cho đơn giản +
 * bền vững (historyId chuẩn hơn nhưng phức tạp hơn cho phạm vi demo). Kết hợp
 * dedup theo externalId (Message-ID) nên không lo lấy trùng.
 */
import { google } from "googleapis";
import type { GoogleOAuthClient } from "./gmail-oauth";
import type { Connector, FetchParams, FetchResult, RawEvent } from "./contracts";

export class GmailConnector implements Connector {
  readonly sourceType = "gmail" as const;

  constructor(private readonly auth: GoogleOAuthClient) {}

  async fetch(params: FetchParams): Promise<FetchResult> {
    const gmail = google.gmail({ version: "v1", auth: this.auth });
    const max = params.maxEvents ?? 25;
    const q = buildQuery(params);

    // 1) Liệt kê id message khớp query.
    const list = await gmail.users.messages.list({
      userId: "me",
      q,
      maxResults: max,
    });
    const ids = (list.data.messages ?? []).map((m) => m.id!).filter(Boolean);

    // 2) Lấy chi tiết từng message → RawEvent.
    const events: RawEvent[] = [];
    let newestMs = cursorToMs(params.cursor);
    for (const id of ids) {
      const full = await gmail.users.messages.get({
        userId: "me",
        id,
        format: "full",
      });
      const ev = toRawEvent(full.data);
      if (!ev) continue;
      // Chỉ nhận cái mới hơn cursor (query after: đã lọc thô, đây lọc chính xác).
      if (ev.timestamp.getTime() <= cursorToMs(params.cursor)) continue;
      events.push(ev);
      newestMs = Math.max(newestMs, ev.timestamp.getTime());
    }

    // Cursor mới = timestamp mới nhất đã thấy (giây epoch, hợp với Gmail after:).
    const nextCursor =
      events.length > 0 ? String(Math.floor(newestMs / 1000)) : params.cursor;
    return { events, nextCursor };
  }
}

// ── Query builder ──
// Kết hợp 2 tiêu chí bằng OR trong MỘT query (không lặp nhiều lần gọi API):
//   (from/to của thành viên tổ chức)  OR  (label AIV)
// Lọc theo email thành viên chắc chắn hơn vì không phụ thuộc việc gắn nhãn.
export function buildQuery(params: FetchParams): string {
  const clauses: string[] = [];

  // Từng email thành viên → (from:x OR to:x) — to: ở Gmail bao gồm cả cc.
  const emails = (params.memberEmails ?? [])
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  for (const e of emails) {
    clauses.push(`from:${e}`);
    clauses.push(`to:${e}`);
  }

  if (params.filterLabel) clauses.push(`label:${params.filterLabel}`);

  const afterSec = params.cursor
    ? Number(params.cursor)
    : Math.floor(
        (Date.now() - (params.backfillDays ?? 90) * 86400_000) / 1000,
      );

  // Nếu có tiêu chí nào → bọc trong {..} (Gmail hiểu là OR) + giới hạn thời gian.
  const scope = clauses.length > 0 ? `{${clauses.join(" ")}}` : "";
  return `${scope} after:${afterSec}`.trim();
}

function cursorToMs(cursor: string | null): number {
  if (!cursor) return 0;
  const n = Number(cursor);
  return Number.isFinite(n) ? n * 1000 : 0;
}

// ── Parse một Gmail message payload thô → RawEvent ──
type GmailMessage = {
  id?: string | null;
  threadId?: string | null;
  internalDate?: string | null;
  payload?: GmailPart | null;
};
type GmailPart = {
  mimeType?: string | null;
  filename?: string | null;
  headers?: Array<{ name?: string | null; value?: string | null }> | null;
  body?: { data?: string | null } | null;
  parts?: GmailPart[] | null;
};

function toRawEvent(msg: GmailMessage): RawEvent | null {
  if (!msg.id) return null;
  const headers = msg.payload?.headers ?? [];
  const get = (name: string) =>
    headers.find((h) => (h.name ?? "").toLowerCase() === name.toLowerCase())
      ?.value ?? null;

  const messageId = get("Message-ID") ?? msg.id;
  const from = parseAddress(get("From"));
  const to = parseAddressList(get("To"));
  const subject = get("Subject");
  const dateMs = msg.internalDate
    ? Number(msg.internalDate)
    : Date.parse(get("Date") ?? "") || Date.now();

  const body = cleanBody(extractText(msg.payload ?? null));
  if (!body.trim()) return null;

  return {
    sourceType: "gmail",
    externalId: messageId,
    threadId: msg.threadId ?? null,
    authorHandle: from.email,
    authorDisplay: from.name,
    recipients: to.map((a) => a.email).filter((e): e is string => Boolean(e)),
    contextLabel: subject,
    timestamp: new Date(dateMs),
    text: body,
    raw: msg,
  };
}

// ── Trích text/plain (ưu tiên) từ cây MIME ──
function extractText(part: GmailPart | null): string {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) {
    return decodeB64Url(part.body.data);
  }
  if (part.parts?.length) {
    // Ưu tiên text/plain; fallback ghép mọi text.
    const plain = part.parts.find((p) => p.mimeType === "text/plain");
    if (plain) return extractText(plain);
    return part.parts.map((p) => extractText(p)).join("\n");
  }
  if (part.mimeType === "text/html" && part.body?.data) {
    return stripHtml(decodeB64Url(part.body.data));
  }
  return "";
}

function decodeB64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
    "utf-8",
  );
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

// Bỏ chữ ký / phần quote lồng (dòng bắt đầu bằng ">" hoặc "On ... wrote:").
function cleanBody(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue; // quote lồng
    if (/^On .*wrote:$/i.test(line.trim())) break; // header reply
    if (/^-{2,}\s*$/.test(line.trim())) break; // ranh giới chữ ký
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ── Parse địa chỉ "Tên <email@x>" ──
function parseAddress(raw: string | null): {
  name: string | null;
  email: string | null;
} {
  if (!raw) return { name: null, email: null };
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || null, email: m[2].trim().toLowerCase() };
  if (raw.includes("@")) return { name: null, email: raw.trim().toLowerCase() };
  return { name: raw.trim() || null, email: null };
}

function parseAddressList(
  raw: string | null,
): Array<{ name: string | null; email: string | null }> {
  if (!raw) return [];
  return raw.split(",").map((p) => parseAddress(p));
}
