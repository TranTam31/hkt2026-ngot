/**
 * Verify DB kết nối + CRUD cơ bản.
 * Chạy SAU khi đã db:setup và db:migrate.
 *   npx tsx scripts/db-check.ts
 */
import "./_env";
import { db } from "@/lib/db";
import { teams } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";

async function main() {
  const protections = await db.execute<{
    rls_count: number;
    policy_count: number;
    trigger_count: number;
    constraint_count: number;
  }>(sql`
    select
      (select count(*)::int
       from pg_class
       where relname in (
         'source_documents', 'source_document_versions',
         'source_chunks', 'document_version_items'
       ) and relrowsecurity) as rls_count,
      (select count(*)::int
       from pg_policies
       where policyname = 'raw_context_server_only'
         and tablename in (
           'source_documents', 'source_document_versions',
           'source_chunks', 'document_version_items'
         )) as policy_count,
      (select count(*)::int
       from pg_trigger
       where tgname in (
         'source_document_versions_immutable',
         'source_chunks_evidence_immutable'
       ) and not tgisinternal) as trigger_count,
      (select count(*)::int
       from pg_constraint
       where conname in (
         'sd_active_retention_check',
         'sc_active_retrieval_check',
         'sdv_content_hash_check',
         'sdv_version_positive_check',
         'sdv_byte_size_check',
         'sdv_extracted_text_check'
       )) as constraint_count
  `);
  const guard = protections[0];
  if (
    !guard ||
    Number(guard.rls_count) !== 4 ||
    Number(guard.policy_count) !== 4 ||
    Number(guard.trigger_count) !== 2 ||
    Number(guard.constraint_count) !== 6
  ) {
    throw new Error(
      "DB thiếu RLS/trigger/constraint bảo vệ raw context. Hãy chạy npm run db:migrate.",
    );
  }
  console.log("raw-context guards ok");

  // Insert
  const [team] = await db
    .insert(teams)
    .values({ name: "__db_check_temp__" })
    .returning();
  console.log("insert ok:", team.id);

  // Select
  const rows = await db.select().from(teams).where(eq(teams.id, team.id));
  if (rows.length !== 1) throw new Error("select không trả đúng 1 row");
  console.log("select ok:", rows[0].name);

  // Delete (dọn dẹp)
  await db.delete(teams).where(eq(teams.id, team.id));
  console.log("delete ok");

  console.log("DB OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("❌ db-check lỗi:", e);
  process.exit(1);
});
