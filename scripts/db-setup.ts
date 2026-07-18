/**
 * Bật extension pgvector trên Supabase.
 * Chạy TRƯỚC khi `npm run db:migrate`.
 *   npx tsx scripts/db-setup.ts
 */
import "./_env";
import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL chưa được set trong .env.local");

  const sql = postgres(url, { prepare: false });
  try {
    await sql`create extension if not exists vector;`;
    console.log("✅ pgvector extension đã bật (hoặc đã tồn tại).");
  } finally {
    await sql.end();
  }
}

main().catch((e) => {
  console.error("❌ db-setup lỗi:", e);
  process.exit(1);
});
