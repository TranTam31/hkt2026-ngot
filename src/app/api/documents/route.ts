import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { listSourceDocuments } from "@/lib/ingestion/queries";

export const runtime = "nodejs";

export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  return NextResponse.json({ documents: await listSourceDocuments(me.id) });
}
