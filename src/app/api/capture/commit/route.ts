import { NextResponse } from "next/server";
import { commit, type CommitItem } from "@/lib/extraction/pipeline";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const items: CommitItem[] = body?.items ?? [];
    const authorId: string | null = body?.authorId ?? null;
    const sourceLink: string | null = body?.sourceLink ?? null;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: "Không có item nào để lưu." },
        { status: 400 },
      );
    }

    const saved = await commit(items, { authoredBy: authorId, sourceLink });
    return NextResponse.json({ saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
