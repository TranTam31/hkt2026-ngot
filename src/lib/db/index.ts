import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set. Add it to .env.local (see .env.example).");
}

// Supabase session pooler giới hạn ~15 client. Giữ pool NHỎ + nhả sớm để
// dev server + script không đụng trần "max clients reached".
const client = postgres(connectionString, {
  prepare: false, // tương thích connection pooler
  max: 5, // tối đa 5 connection cho process này
  idle_timeout: 20, // giây: nhả connection rảnh sau 20s
  max_lifetime: 60 * 5, // giây: tái tạo connection sau 5 phút
});

export const db = drizzle(client, { schema });
export { schema };
