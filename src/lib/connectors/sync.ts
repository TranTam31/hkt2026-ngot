/**
 * Orchestrator: connector → dedup → lưu email thô → extract → đề xuất duyệt.
 *
 * Luồng "duyệt trước khi lưu": hàm này KHÔNG ghi knowledge_item. Nó trả về
 * danh sách đề xuất (proposals) để UI hiển thị; user duyệt rồi mới commit.
 * Email thô thì có lưu ngay (làm manh mối identity + audit) — không phải
 * tri thức, chỉ là kho nguồn.
 */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailMessage, knowledgeItem, syncState, users } from "@/lib/db/schema";
import { extract } from "@/lib/extraction/extract";
import type { ExtractedItem } from "@/lib/extraction/schema";
import type { RosterEntry } from "@/lib/extraction/prompt";
import { GmailConnector } from "./gmail";
import { clientWithToken } from "./gmail-oauth";
import { dedupBatch } from "./dedup";
import { resolvePerson, type RosterPerson } from "./identity";
import type { RawEvent } from "./contracts";

export type Proposal = {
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
  items: ExtractedItem[];
};

export type SyncOutcome = {
  fetched: number;
  deduped: number;
  newAfterDbCheck: number;
  proposals: Proposal[];
  nextCursor: string | null;
};

/** Chạy một chu kỳ đồng bộ Gmail cho một user, trả đề xuất để duyệt. */
export async function runGmailSync(userId: string): Promise<SyncOutcome> {
  const state = await loadState(userId);
  if (!state) {
    throw new Error("Chưa kết nối Gmail. Hãy bấm Kết nối Gmail trước.");
  }

  const connector = new GmailConnector(
    clientWithToken({
      accessToken: state.accessToken,
      refreshToken: state.refreshToken,
    }),
  );

  // Roster tải trước — cần email thành viên để dựng bộ lọc Gmail.
  const roster = await loadRosterPeople();
  const memberEmails = roster
    .map((p) => p.email)
    .filter((e): e is string => Boolean(e));

  // 1) Lấy về + dedup trong mẻ. Bộ lọc: (email thành viên from/to) OR label.
  // Lần đầu (chưa có cursor) chỉ backfill 3 ngày gần nhất; các lần sau
  // đi theo cursor nên backfillDays không ảnh hưởng.
  let events;
  let nextCursor;
  try {
    const res = await connector.fetch({
      cursor: state.cursor,
      filterLabel: state.filterLabel,
      memberEmails,
      backfillDays: 3,
      maxEvents: 25,
    });
    events = res.events;
    nextCursor = res.nextCursor;
  } catch (e) {
    // Người dùng đã revoke quyền từ phía Google → token chết.
    // Tự động ngắt kết nối (xóa state) + báo lỗi rõ để UI cập nhật.
    if (isAuthError(e)) {
      await disconnectGmail(userId);
      throw new Error(
        "Kết nối Gmail đã hết hiệu lực (có thể bạn đã thu hồi quyền từ Google). Đã ngắt kết nối — vui lòng kết nối lại.",
      );
    }
    throw e;
  }
  const deduped = dedupBatch(events);

  // 2) Bỏ những cái đã có trong DB (externalId đã ingest lần trước).
  const fresh = await filterNewByDb(deduped);

  // 3) Lưu email thô (kho nguồn) + resolve tác giả.
  await saveRawEmails(userId, fresh, roster);

  // 4) Extract từng event → đề xuất.
  const rosterEntries = toRosterEntries(roster);
  const proposals: Proposal[] = [];
  for (const ev of fresh) {
    const items = await extract(ev.text, rosterEntries);
    if (items.length === 0) continue;
    const r = resolvePerson(ev.authorHandle, ev.authorDisplay, roster);
    proposals.push({
      externalId: ev.externalId,
      contentHash: ev.contentHash,
      contextLabel: ev.contextLabel,
      timestamp: ev.timestamp.toISOString(),
      sourceLink: `Gmail — ${ev.contextLabel ?? "(no subject)"}`,
      author: {
        rawHandle: r.rawHandle,
        userId: r.userId,
        method: r.method,
      },
      items,
    });
  }

  // 5) Cập nhật cursor (chỉ tiến, không lùi).
  await db
    .update(syncState)
    .set({ cursor: nextCursor, lastSyncedAt: new Date() })
    .where(eq(syncState.id, state.id));

  return {
    fetched: events.length,
    deduped: deduped.length,
    newAfterDbCheck: fresh.length,
    proposals,
    nextCursor,
  };
}

// ── Trạng thái kết nối (cho UI) ──

export type GmailStatus = {
  connected: boolean;
  account: string | null; // email đã kết nối
  lastSyncedAt: string | null; // ISO, lần đồng bộ gần nhất
};

/** Lấy trạng thái kết nối Gmail của một user để hiển thị trên UI. */
export async function getGmailStatus(userId: string): Promise<GmailStatus> {
  const state = await loadState(userId);
  if (!state || !state.accessToken) {
    return { connected: false, account: null, lastSyncedAt: null };
  }
  return {
    connected: true,
    account: state.account,
    lastSyncedAt: state.lastSyncedAt
      ? state.lastSyncedAt.toISOString()
      : null,
  };
}

/** Ngắt kết nối HOÀN TOÀN: xóa sạch sync_state (token + cursor) khỏi DB. */
export async function disconnectGmail(userId: string): Promise<void> {
  await db
    .delete(syncState)
    .where(
      and(eq(syncState.userId, userId), eq(syncState.sourceType, "gmail")),
    );
}

/** Nhận diện lỗi xác thực (token chết / đã bị revoke) từ Google API. */
function isAuthError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const msg = e.message.toLowerCase();
  const code = (e as { code?: number | string }).code;
  return (
    code === 401 ||
    code === 403 ||
    code === "401" ||
    msg.includes("invalid_grant") ||
    msg.includes("invalid credentials") ||
    msg.includes("token has been expired or revoked") ||
    msg.includes("no refresh token") ||
    msg.includes("unauthorized")
  );
}

// ── Helpers ──

type FreshEvent = RawEvent & { contentHash: string };

async function loadState(userId: string) {
  const [row] = await db
    .select()
    .from(syncState)
    .where(
      and(eq(syncState.userId, userId), eq(syncState.sourceType, "gmail")),
    )
    .limit(1);
  return row ?? null;
}

/** Loại các event có externalId ĐÃ tồn tại trong knowledge_item hoặc email_message. */
async function filterNewByDb(events: FreshEvent[]): Promise<FreshEvent[]> {
  const ids = events.map((e) => e.externalId).filter(Boolean);
  if (ids.length === 0) return events;

  const inKnowledge = await db
    .select({ externalId: knowledgeItem.externalId })
    .from(knowledgeItem)
    .where(inArray(knowledgeItem.externalId, ids));
  const inEmail = await db
    .select({ externalId: emailMessage.externalId })
    .from(emailMessage)
    .where(inArray(emailMessage.externalId, ids));

  const seen = new Set<string>();
  for (const r of inKnowledge) if (r.externalId) seen.add(r.externalId);
  for (const r of inEmail) if (r.externalId) seen.add(r.externalId);
  return events.filter((e) => !seen.has(e.externalId));
}

async function saveRawEmails(
  ownerId: string,
  events: FreshEvent[],
  roster: RosterPerson[],
): Promise<void> {
  if (events.length === 0) return;
  const rows = events.map((ev) => {
    const r = resolvePerson(ev.authorHandle, ev.authorDisplay, roster);
    return {
      ownerId,
      externalId: ev.externalId,
      threadId: ev.threadId,
      fromEmail: ev.authorHandle,
      fromName: ev.authorDisplay,
      toEmails: ev.recipients,
      subject: ev.contextLabel,
      bodyText: ev.text,
      sentAt: ev.timestamp,
      resolvedAuthorId: r.userId,
    };
  });
  // onConflictDoNothing: externalId unique → an toàn nếu chạy lại.
  await db.insert(emailMessage).values(rows).onConflictDoNothing();
}

async function loadRosterPeople(): Promise<RosterPerson[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      aliases: users.aliases,
      active: users.active,
    })
    .from(users);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    aliases: r.aliases ?? [],
    active: r.active,
  }));
}

function toRosterEntries(people: RosterPerson[]): RosterEntry[] {
  return people.map((p) => ({
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    team: null,
  }));
}
