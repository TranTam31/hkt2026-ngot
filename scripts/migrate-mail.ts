/**
 * Migration thủ công CHỈ cho tính năng mail-integration.
 * Thêm 2 bảng (sync_state, email_message) + 2 cột dedup vào knowledge_item.
 * KHÔNG đụng users/seed data (tránh truncate khi db:push).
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

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS email_message (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      external_id text NOT NULL,
      thread_id text,
      from_email text,
      from_name text,
      to_emails jsonb NOT NULL DEFAULT '[]'::jsonb,
      subject text,
      body_text text NOT NULL DEFAULT '',
      sent_at timestamptz,
      resolved_author_id uuid REFERENCES users(id),
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS email_external_uq
      ON email_message (external_id);
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS email_owner_idx ON email_message (owner_id);
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS email_thread_idx ON email_message (thread_id);
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS email_from_idx ON email_message (from_email);
  `);

  console.log("MIGRATE MAIL OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("migrate lỗi:", e);
  process.exit(1);
});
