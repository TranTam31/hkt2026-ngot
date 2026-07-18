import {
  pgTable,
  uuid,
  text,
  boolean,
  jsonb,
  timestamp,
  vector,
  index,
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
  },
  (t) => [
    index("ki_type_idx").on(t.type),
    index("ki_team_idx").on(t.teamId),
    // HNSW index cho vector similarity search (cosine).
    index("ki_embedding_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
  ],
);

// ─────────────────────────────────────────────────────────────
// Item ↔ People — CHỊU ĐƯỢC null (entity resolution chưa xong).
// user_id null = chưa resolve; raw_name luôn giữ tên thô từ text.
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
    resolved: boolean("resolved").notNull().default(false),
    // Trùng tên: có ≥2 ứng viên khớp → cần người chọn (Phase 8).
    ambiguous: boolean("ambiguous").notNull().default(false),
    // Các user_id ứng viên (khi ambiguous) → gợi ý cho màn resolve.
    candidateIds: jsonb("candidate_ids").$type<string[]>().notNull().default([]),
    // Người NGOÀI tổ chức (vendor/khách): đã xử lý nhưng KHÔNG gán user nội bộ.
    // userId=null + resolved=true + external=true → rời hàng đợi, giữ rawName.
    external: boolean("external").notNull().default(false),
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

export type Team = typeof teams.$inferSelect;
export type User = typeof users.$inferSelect;
export type KnowledgeItem = typeof knowledgeItem.$inferSelect;
export type ItemPerson = typeof itemPeople.$inferSelect;
export type ItemLink = typeof itemLinks.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
