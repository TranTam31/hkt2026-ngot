import { NextResponse } from "next/server";
import { answer } from "@/lib/rag/answer";
import { getCurrentUser } from "@/lib/auth/session";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const question: string = (body?.question ?? "").toString();

    if (!question.trim()) {
      return NextResponse.json({ error: "question trống." }, { status: 400 });
    }

    const user = await getCurrentUser();
    const result = await answer(question, [], user);
    return NextResponse.json(result);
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
