import {
  pgTable,
  uuid,
  text,
  boolean,
  jsonb,
  timestamp,
  vector,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// ─────────────────────────────────────────────────────────────
// Teams
// ─────────────────────────────────────────────────────────────
export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
});

// ─────────────────────────────────────────────────────────────
// Users — KHÔNG BAO GIỜ XÓA, chỉ set active=false khi rời tổ chức.
// aliases: các cách gọi khác nhau (tích lũy dần cho entity resolution).
// ─────────────────────────────────────────────────────────────
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email"),
  role: text("role"),
  teamId: uuid("team_id").references(() => teams.id),
  active: boolean("active").notNull().default(true),
  aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
  // Auth tối giản (demo): username duy nhất + password PLAINTEXT (KHÔNG hash).
  // ⚠️ Chỉ dùng cho hackathon/demo, tuyệt đối không dùng thật.
  username: text("username").unique(),
  password: text("password"),
});

// ─────────────────────────────────────────────────────────────
// Knowledge Item — MỘT bảng cho MỌI loại tri thức.
// type: enum MỞ ('decision'|'blocker'|'status'|'risk'|... thêm không cần migrate).
// attributes: JSONB field riêng theo type.
// source_text: RAW gốc (chống bịa + citation) — luôn có.
// embedding: vector 768 chiều (khớp gemini-embedding-001).
// ─────────────────────────────────────────────────────────────
export const knowledgeItem = pgTable(
  "knowledge_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    attributes: jsonb("attributes")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    sourceText: text("source_text").notNull(),
    sourceLink: text("source_link"),
    authoredBy: uuid("authored_by").references(() => users.id),
    teamId: uuid("team_id").references(() => teams.id),
    visibility: text("visibility").notNull().default("org"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    embedding: vector("embedding", { dimensions: 768 }),
    // ── Dedup connector (Gmail/Slack/...) ──
    // externalId: id gốc từ nguồn (vd Gmail Message-ID) → unique, chặn trùng khi sync lại.
    // contentHash: sha256(normalize(author+ts+text)) → chặn trùng 1-1 / group copy.
    externalId: text("external_id"),
    contentHash: text("content_hash"),
  },
  (t) => [
    index("ki_type_idx").on(t.type),
    index("ki_team_idx").on(t.teamId),
    uniqueIndex("ki_external_id_uq").on(t.externalId),
    index("ki_content_hash_idx").on(t.contentHash),
    // HNSW index cho vector similarity search (cosine).
    index("ki_embedding_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
  ],
);

// ─────────────────────────────────────────────────────────────
// Item ↔ People — CHỊU ĐƯỢC null (tên lạ ngoài danh bạ).
// user_id null = không khớp danh bạ; raw_name luôn giữ tên thô từ text.
// ─────────────────────────────────────────────────────────────
export const itemPeople = pgTable(
  "item_people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => knowledgeItem.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id),
    rawName: text("raw_name").notNull(),
    relation: text("relation").notNull(), // 'owner'|'mentioned'|'raised_by'
  },
  (t) => [
    index("ip_item_idx").on(t.itemId),
    index("ip_user_idx").on(t.userId),
  ],
);

// ─────────────────────────────────────────────────────────────
// Item ↔ Item links — nối các mẩu tri thức (blocker↔decision, ...).
// relation: 'blocks'|'caused_by'|'depends_on'|'duplicates'|'relates_to'
// ─────────────────────────────────────────────────────────────
export const itemLinks = pgTable(
  "item_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fromId: uuid("from_id")
      .notNull()
      .references(() => knowledgeItem.id, { onDelete: "cascade" }),
    toId: uuid("to_id")
      .notNull()
      .references(() => knowledgeItem.id, { onDelete: "cascade" }),
    relation: text("relation").notNull(),
  },
  (t) => [index("il_from_idx").on(t.fromId)],
);

// ──────────────────────────────────────────────────
// Conversations — phiên hỏi đáp nhiều lượt (chat) của một user.
// title: lấy từ câu hỏi đầu tiên. updatedAt: để sắp xếp sidebar.
// ──────────────────────────────────────────────────
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    title: text("title").notNull().default("Hội thoại mới"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("conv_user_idx").on(t.userId)],
);

// ──────────────────────────────────────────────────
// Messages — từng lượt trong một conversation.
// role: 'user' | 'assistant'. sources: snapshot nguồn RAG (jsonb) cho câu trả lời.
// ──────────────────────────────────────────────────
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // 'user' | 'assistant'
    content: text("content").notNull(),
    // Nguồn RAG kèm theo câu trả lời của assistant (RetrievedChunk[] rút gọn).
    sources: jsonb("sources").$type<unknown[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("msg_conv_idx").on(t.conversationId)],
);

// ──────────────────────────────────────────────────
// Sync state — con trỏ (cursor) đồng bộ mỗi nguồn+tài khoản.
// Gmail dùng historyId; nguồn khác có thể dùng timestamp/ts.
// Nhờ cursor bền vững do nền tảng cấp → không sót, không lấy trùng.
// ──────────────────────────────────────────────────
export const syncState = pgTable(
  "sync_state",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceType: text("source_type").notNull(), // 'gmail' | 'slack' | ...
    account: text("account").notNull(), // địa chỉ email / workspace
    cursor: text("cursor"), // historyId (Gmail) / ts (Slack)
    // OAuth token (demo: lưu thô — production phải mã hoá / dùng secret store).
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    tokenExpiry: timestamp("token_expiry", { withTimezone: true }),
    // Bộ lọc phạm vi: với Gmail = tên label được kéo (vd 'AIV').
    filterLabel: text("filter_label"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("sync_user_source_uq").on(t.userId, t.sourceType, t.account),
  ],
);

// ──────────────────────────────────────────────────
// Email message — LƯU email thô sau khi connect Gmail (ý người dùng:
// giữ "bức tranh tổng thể" làm manh mối resolve identity + audit).
// Không phải mọi email đều thành knowledge_item; đây là kho nguồn.
// externalId = Gmail Message-ID (unique) → chống trùng khi sync lại.
// ──────────────────────────────────────────────────
export const emailMessage = pgTable(
  "email_message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id") // user đã connect hộp thư này
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(), // Gmail Message-ID
    threadId: text("thread_id"), // Gmail threadId → gộp luồng
    fromEmail: text("from_email"),
    fromName: text("from_name"),
    toEmails: jsonb("to_emails").$type<string[]>().notNull().default([]),
    subject: text("subject"),
    bodyText: text("body_text").notNull().default(""),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    // resolvedAuthorId: user hệ thống ứng với fromEmail (null nếu chưa map).
    resolvedAuthorId: uuid("resolved_author_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("email_external_uq").on(t.externalId),
    index("email_owner_idx").on(t.ownerId),
    index("email_thread_idx").on(t.threadId),
    index("email_from_idx").on(t.fromEmail),
  ],
);

export type Team = typeof teams.$inferSelect;
export type User = typeof users.$inferSelect;
export type KnowledgeItem = typeof knowledgeItem.$inferSelect;
export type ItemPerson = typeof itemPeople.$inferSelect;
export type ItemLink = typeof itemLinks.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type SyncState = typeof syncState.$inferSelect;
export type EmailMessage = typeof emailMessage.$inferSelect;
