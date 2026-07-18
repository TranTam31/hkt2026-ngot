import { NextResponse } from "next/server";
import { analyze } from "@/lib/extraction/pipeline";
import { getCurrentUser } from "@/lib/auth/session";
import { createAnalysisReceipt } from "@/lib/extraction/analysis-receipt";
import { getWorkIntentTokenSecret } from "@/lib/work-intent/context";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const me = await getCurrentUser();
    if (!me || !me.active) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const body = await req.json();
    const rawText: string = (body?.rawText ?? "").toString().trim();

    if (!rawText.trim()) {
      return NextResponse.json({ error: "rawText trống." }, { status: 400 });
    }
    if (rawText.length > 100_000) {
      return NextResponse.json(
        { error: "Nội dung vượt giới hạn 100.000 ký tự." },
        { status: 413 },
      );
    }

    // Candidate sẽ publish org, nên chỉ reconcile với canonical org.
    const reconciled = await analyze(rawText, null);
    const analysisReceipt = createAnalysisReceipt({
      userId: me.id,
      items: reconciled.map((entry) => ({
        item: entry.item,
        embedding: entry.embedding,
        verdict: entry.verdict,
        targetId: entry.targetId,
      })),
      document: { kind: "paste", rawText },
      secret: getWorkIntentTokenSecret(),
    });
    return NextResponse.json({ reconciled, analysisReceipt });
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
