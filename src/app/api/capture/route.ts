import { NextResponse } from "next/server";
import { extract } from "@/lib/extraction/extract";
import { persistItems } from "@/lib/extraction/persist";
import { getRoster } from "@/lib/db/queries";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawText: string = (body?.rawText ?? "").toString();
    const authorId: string | null = body?.authorId ?? null;

    if (!rawText.trim()) {
      return NextResponse.json(
        { error: "rawText trống." },
        { status: 400 },
      );
    }

    const roster = await getRoster();
    const items = await extract(rawText, roster);

    if (items.length === 0) {
      return NextResponse.json({ items: [], saved: [] });
    }

    const saved = await persistItems(items, { authoredBy: authorId });

    // Trả cả items (chi tiết để preview) và saved (id + số người chưa resolve).
    return NextResponse.json({ items, saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định";
    // 429 từ Gemini → báo rõ để user biết là rate limit.
    const isRate = /429|quota|rate/i.test(msg);
    return NextResponse.json(
      { error: isRate ? "Gemini rate limit (429). Thử lại sau ít giây." : msg },
      { status: isRate ? 429 : 500 },
    );
  }
}
