import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { persistItems } from "@/lib/extraction/persist";
import { getRoster } from "@/lib/db/queries";
import type { Proposal } from "@/lib/connectors/sync";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Lưu các đề xuất từ Gmail mà user ĐÃ DUYỆT vào kho tri thức. */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const proposals: Proposal[] = body?.proposals ?? [];
    if (!Array.isArray(proposals) || proposals.length === 0) {
      return NextResponse.json(
        { error: "Không có đề xuất nào để lưu." },
        { status: 400 },
      );
    }

    const roster = await getRoster();
    let savedCount = 0;

    for (const p of proposals) {
      if (!p.items || p.items.length === 0) continue;
      // Tác giả = user đã resolve được; fallback = người bấm sync.
      const authoredBy = p.author.userId ?? me.id;
      const saved = await persistItems(p.items, {
        authoredBy,
        teamId: me.teamId,
        sourceLink: p.sourceLink,
        createdAt: p.timestamp ? new Date(p.timestamp) : null,
        externalId: p.externalId,
        contentHash: p.contentHash,
        roster,
      });
      savedCount += saved.length;
    }

    return NextResponse.json({ saved: savedCount });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi lưu tri thức";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
