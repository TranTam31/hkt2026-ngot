import { NextResponse } from "next/server";
import { commit, type CommitItem } from "@/lib/extraction/pipeline";
import { getCurrentUser } from "@/lib/auth/session";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    // Tác giả = user đang đăng nhập (không nhận từ client nữa).
    const me = await getCurrentUser();
    if (!me) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const body = await req.json();
    const items: CommitItem[] = body?.items ?? [];

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: "Không có item nào để lưu." },
        { status: 400 },
      );
    }

    const saved = await commit(items, {
      authoredBy: me.id,
      teamId: me.teamId,
    });
    return NextResponse.json({ saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
