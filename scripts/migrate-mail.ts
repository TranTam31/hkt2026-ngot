/**
 * Migration thủ công CHỈ cho tính năng mail-integration.
 * Thêm bảng sync_state + 2 cột dedup (external_id, content_hash) vào
 * knowledge_item. KHÔNG đụng users/seed data (tránh truncate khi db:push).
 *   npx tsx scripts/migrate-mail.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

async function main() {
  await db.execute(sql`
    ALTER TABLE knowledge_item
      ADD COLUMN IF NOT EXISTS external_id text,
      ADD COLUMN IF NOT EXISTS content_hash text;
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS ki_external_id_uq
      ON knowledge_item (external_id);
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS ki_content_hash_idx
      ON knowledge_item (content_hash);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sync_state (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_type text NOT NULL,
      account text NOT NULL,
      cursor text,
      access_token text,
      refresh_token text,
      token_expiry timestamptz,
      filter_label text,
      last_synced_at timestamptz
    );
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS sync_user_source_uq
      ON sync_state (user_id, source_type, account);
  `);

  console.log("MIGRATE MAIL OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("migrate lỗi:", e);
  process.exit(1);
});
