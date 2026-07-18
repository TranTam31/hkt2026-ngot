import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { runGmailSync } from "@/lib/connectors/sync";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Chạy một chu kỳ đồng bộ Gmail → trả về đề xuất để duyệt (chưa lưu tri thức). */
export async function POST() {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }
  try {
    const outcome = await runGmailSync(me.id);
    return NextResponse.json(outcome);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi đồng bộ Gmail";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
