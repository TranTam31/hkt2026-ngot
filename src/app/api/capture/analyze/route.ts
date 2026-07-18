import { NextResponse } from "next/server";
import { analyze } from "@/lib/extraction/pipeline";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawText: string = (body?.rawText ?? "").toString();

    if (!rawText.trim()) {
      return NextResponse.json({ error: "rawText trống." }, { status: 400 });
    }

    const reconciled = await analyze(rawText);
    return NextResponse.json({ reconciled });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định";
    const isRate = /429|quota|rate/i.test(msg);
    return NextResponse.json(
      {
        error: isRate
          ? "Hệ thống đang bận (Gemini rate limit). Đã tự thử lại nhưng chưa được — vui lòng đợi ~30 giây rồi bấm lại."
          : msg,
      },
      { status: isRate ? 429 : 500 },
    );
  }
}
