import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  real,
  jsonb,
  timestamp,
  vector,
  index,
  uniqueIndex,
  check,
  AnyPgColumn,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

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
  // Chuỗi password hash có salt; tên cột legacy được giữ để tránh migration phá vỡ.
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
    // Versioning bất biến: thay đổi có ý nghĩa luôn tạo revision mới.
    // versionSetId nhóm các revision của cùng một mẩu tri thức.
    versionSetId: uuid("version_set_id").notNull().defaultRandom(),
    revision: integer("revision").notNull().default(1),
    isCurrent: boolean("is_current").notNull().default(true),
    validTo: timestamp("valid_to", { withTimezone: true }),
    // Hash nội dung canonical để chống ghi trùng do retry ở tầng commit.
    contentHash: text("content_hash"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    embedding: vector("embedding", { dimensions: 768 }),
  },
  (t) => [
    index("ki_type_idx").on(t.type),
    index("ki_team_idx").on(t.teamId),
    index("ki_version_set_idx").on(t.versionSetId, t.revision),
    index("ki_current_idx").on(t.isCurrent),
    index("ki_content_hash_idx").on(t.contentHash),
    index("ki_attributes_gin_idx").using("gin", t.attributes),
    index("ki_search_fts_idx").using(
      "gin",
      sql`(
        setweight(to_tsvector('simple', coalesce(${t.title}, '')), 'A') ||
        setweight(to_tsvector('simple', coalesce(${t.body}, '')), 'B') ||
        setweight(to_tsvector('simple', coalesce(${t.sourceText}, '')), 'C')
      )`,
    ),
    uniqueIndex("ki_version_set_revision_uidx").on(t.versionSetId, t.revision),
    uniqueIndex("ki_current_version_set_uidx")
      .on(t.versionSetId)
      .where(sql`${t.isCurrent} = true`),
    // Mỗi output của một work-intent chỉ được materialize một lần, kể cả hai
    // request finalize chạy đồng thời hoặc retry sau lỗi giữa chừng.
    uniqueIndex("ki_workflow_item_uidx")
      .on(
        sql`(${t.attributes}->>'workflow_id')`,
        sql`(${t.attributes}->>'workflow_item_index')`,
      )
      .where(
        sql`${t.attributes} ? 'workflow_id' and ${t.attributes} ? 'workflow_item_index'`,
      ),
    check("ki_revision_positive_check", sql`${t.revision} >= 1`),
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
// relation: 'blocks'|'caused_by'|'depends_on'|'duplicates'|'relates_to'|
//           'supersedes'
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
  (t) => [
    index("il_from_idx").on(t.fromId),
    index("il_to_idx").on(t.toId),
    uniqueIndex("il_edge_uidx").on(t.fromId, t.toId, t.relation),
    check("il_no_self_check", sql`${t.fromId} <> ${t.toId}`),
  ],
);

// ─────────────────────────────────────────────────────────────
// Source documents — provenance của dữ liệu, KHÔNG thay thế knowledge_item.
// Một document là định danh logic; mỗi lần nhập bản mới tạo một version bất biến.
// ─────────────────────────────────────────────────────────────
export const sourceDocuments = pgTable(
  "source_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // text | pdf | docx | image
    mimeType: text("mime_type").notNull(),
    authoredBy: uuid("authored_by").references(() => users.id),
    teamId: uuid("team_id").references(() => teams.id),
    // Nguồn thô mặc định chỉ thuộc người đưa vào. Chỉ thao tác publish tường minh
    // mới được đổi sang org; version/chunk luôn kế thừa quyền từ document này.
    visibility: text("visibility").notNull().default("private"),
    // Kênh nghiệp vụ (manual | email | chat | meeting | slack | ...). Giữ mở để
    // thêm connector mà không cần migration.
    sourceChannel: text("source_channel").notNull().default("manual"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    processingState: text("processing_state").notNull().default("captured"),
    lifecycleState: text("lifecycle_state").notNull().default("active"),
    // Sau mốc này worker có thể expire/archive/purge theo chính sách. Không dùng
    // retentionUntil trực tiếp như quyền truy cập: retrieval vẫn phải lọc lifecycle.
    retentionUntil: timestamp("retention_until", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    latestVersion: integer("latest_version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("sd_team_idx").on(t.teamId),
    index("sd_updated_idx").on(t.updatedAt),
    index("sd_access_idx").on(t.visibility, t.authoredBy, t.lifecycleState),
    index("sd_channel_idx").on(t.sourceChannel),
    index("sd_retention_idx").on(t.retentionUntil),
    check(
      "sd_visibility_check",
      sql`${t.visibility} in ('private', 'org')`,
    ),
    check(
      "sd_private_owner_check",
      sql`${t.visibility} <> 'private' or ${t.authoredBy} is not null`,
    ),
    check(
      "sd_processing_state_check",
      sql`${t.processingState} in ('captured', 'indexing', 'indexed', 'failed')`,
    ),
    check(
      "sd_lifecycle_state_check",
      sql`${t.lifecycleState} in ('active', 'archived', 'purged')`,
    ),
    check(
      "sd_active_retention_check",
      sql`${t.lifecycleState} <> 'active' or ${t.retentionUntil} is not null`,
    ),
    check("sd_latest_version_check", sql`${t.latestVersion} >= 0`),
    check("sd_source_channel_check", sql`length(trim(${t.sourceChannel})) > 0`),
  ],
);

export const sourceDocumentVersions = pgTable(
  "source_document_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => sourceDocuments.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    // Hash bytes gốc (hoặc normalized pasted text). Nullable chỉ để tương thích
    // các version legacy đã tồn tại trước khi lưu dấu vân tay file.
    originalHash: text("original_sha256"),
    contentHash: text("content_hash").notNull(),
    originalFilename: text("original_filename"),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    // Text nguyên bản sau parse/OCR. Đây là bằng chứng nguồn để audit lại.
    extractedText: text("extracted_text").notNull(),
    extractionMethod: text("extraction_method").notNull(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("sdv_document_version_uidx").on(t.documentId, t.version),
    uniqueIndex("sdv_document_original_hash_uidx")
      .on(t.documentId, t.originalHash)
      .where(sql`${t.originalHash} is not null`),
    index("sdv_document_hash_idx").on(t.documentId, t.contentHash),
    index("sdv_document_idx").on(t.documentId),
    check(
      "sdv_original_hash_check",
      sql`${t.originalHash} is null or ${t.originalHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "sdv_content_hash_check",
      sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check("sdv_version_positive_check", sql`${t.version} >= 1`),
    check("sdv_byte_size_check", sql`${t.byteSize} >= 0`),
    check("sdv_extracted_text_check", sql`length(trim(${t.extractedText})) > 0`),
  ],
);

// ─────────────────────────────────────────────────────────────
// Source chunks — ngữ cảnh thô có thể tìm kiếm, KHÔNG phải tri thức chuẩn.
//
// Không lặp visibility/authored_by ở đây: quyền truy cập luôn kế thừa qua
// source_document_versions → source_documents để không thể mở rộng quyền ở child.
// Text/hash/ordinal/locator là định danh bất biến của chunk; migration có trigger
// bảo vệ các trường này. Chỉ active_unverified mới đi vào raw-context retrieval.
// ─────────────────────────────────────────────────────────────
export const sourceChunks = pgTable(
  "source_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentVersionId: uuid("document_version_id")
      .notNull()
      .references(() => sourceDocumentVersions.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    text: text("text").notNull(),
    contentHash: text("content_hash").notNull(),
    sourceLocator: jsonb("source_locator")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    embedding: vector("embedding", { dimensions: 768 }),
    rawAuthor: text("raw_author"),
    // Cho phép null khi chưa resolve hoặc người ngoài tổ chức.
    authorUserId: uuid("author_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    lifecycleState: text("lifecycle_state")
      .notNull()
      .default("captured"),
    confidence: real("confidence"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    supersededBy: uuid("superseded_by").references(
      (): AnyPgColumn => sourceChunks.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("sc_version_ordinal_uidx").on(t.documentVersionId, t.ordinal),
    // Candidate key cho FK kép của document_version_items; bảo đảm provenance
    // không thể trỏ một chunk thuộc version A nhưng khai là version B.
    uniqueIndex("sc_id_version_uidx").on(t.id, t.documentVersionId),
    index("sc_document_version_idx").on(t.documentVersionId),
    index("sc_content_hash_idx").on(t.contentHash),
    index("sc_lifecycle_expiry_idx").on(t.lifecycleState, t.expiresAt),
    index("sc_author_user_idx").on(t.authorUserId),
    index("sc_occurred_idx").on(t.occurredAt),
    index("sc_superseded_by_idx").on(t.supersededBy),
    index("sc_embedding_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
    check("sc_ordinal_check", sql`${t.ordinal} >= 1`),
    check("sc_text_check", sql`length(trim(${t.text})) > 0`),
    check(
      "sc_content_hash_check",
      sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "sc_lifecycle_state_check",
      sql`${t.lifecycleState} in ('captured', 'indexed', 'active_unverified', 'promoted', 'dismissed', 'superseded', 'expired', 'archived')`,
    ),
    check(
      "sc_confidence_check",
      sql`${t.confidence} is null or (${t.confidence} >= 0 and ${t.confidence} <= 1)`,
    ),
    check(
      "sc_no_self_supersede_check",
      sql`${t.supersededBy} is null or ${t.supersededBy} <> ${t.id}`,
    ),
    check(
      "sc_active_retrieval_check",
      sql`${t.lifecycleState} <> 'active_unverified' or (${t.embedding} is not null and ${t.expiresAt} is not null)`,
    ),
  ],
);

// Một knowledge item có thể được nhiều tài liệu/version cùng xác nhận.
// sourceExcerpt giữ đúng đoạn nguồn của version đó, kể cả khi semantic item được reuse.
export const documentVersionItems = pgTable(
  "document_version_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentVersionId: uuid("document_version_id")
      .notNull()
      .references(() => sourceDocumentVersions.id, { onDelete: "cascade" }),
    // Nullable để giữ tương thích provenance cấp document cũ. Với raw-context
    // promotion, đây là cạnh chuẩn chunk → knowledge_item (một chunk có thể hỗ trợ
    // nhiều item; không nhét một promoted_item_id đơn lẻ vào source_chunks).
    sourceChunkId: uuid("source_chunk_id"),
    itemId: uuid("item_id")
      .notNull()
      .references(() => knowledgeItem.id, { onDelete: "cascade" }),
    relation: text("relation").notNull(), // introduced | carried_forward
    sourceExcerpt: text("source_excerpt").notNull(),
    sourceLocator: jsonb("source_locator")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
  },
  (t) => [
    uniqueIndex("dvi_version_item_uidx").on(t.documentVersionId, t.itemId),
    index("dvi_item_idx").on(t.itemId),
    index("dvi_version_idx").on(t.documentVersionId),
    index("dvi_source_chunk_idx").on(t.sourceChunkId),
    foreignKey({
      columns: [t.sourceChunkId, t.documentVersionId],
      foreignColumns: [sourceChunks.id, sourceChunks.documentVersionId],
      name: "dvi_chunk_same_version_fk",
    }).onDelete("no action"),
  ],
);

export type Team = typeof teams.$inferSelect;
export type User = typeof users.$inferSelect;
export type KnowledgeItem = typeof knowledgeItem.$inferSelect;
export type ItemPerson = typeof itemPeople.$inferSelect;
export type ItemLink = typeof itemLinks.$inferSelect;
export type SourceDocument = typeof sourceDocuments.$inferSelect;
export type SourceDocumentVersion = typeof sourceDocumentVersions.$inferSelect;
export type SourceChunk = typeof sourceChunks.$inferSelect;
export type DocumentVersionItem = typeof documentVersionItems.$inferSelect;
