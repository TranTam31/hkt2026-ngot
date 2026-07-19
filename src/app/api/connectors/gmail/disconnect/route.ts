import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { disconnectGmail } from "@/lib/connectors/sync";

export const runtime = "nodejs";

/** Ngắt kết nối Gmail hoàn toàn: xóa sạch token + cursor khỏi DB. */
export async function POST() {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }
  try {
    await disconnectGmail(me.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi ngắt kết nối";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
