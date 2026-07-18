import { NextResponse } from "next/server";
import { answer } from "@/lib/rag/answer";
import { getCurrentUser } from "@/lib/auth/session";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const me = await getCurrentUser();
    if (!me) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }
    if (!me.active) {
      return NextResponse.json(
        { error: "Tài khoản không còn hoạt động." },
        { status: 403 },
      );
    }

    const body = await req.json();
    const parsed = z
      .object({
        question: z.string().trim().min(1).max(2_000),
        mode: z.enum(["auto", "current", "history"]).default("auto"),
      })
      .safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Câu hỏi không hợp lệ." }, { status: 400 });
    }

    const result = await answer(parsed.data.question, {
      mode: parsed.data.mode,
      viewerId: me.id,
    });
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
