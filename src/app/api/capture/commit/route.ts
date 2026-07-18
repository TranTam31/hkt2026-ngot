import { NextResponse } from "next/server";
import { commit, StaleReconciliationError } from "@/lib/extraction/pipeline";
import { getCurrentUser } from "@/lib/auth/session";
import { commitItemsPayloadSchema } from "@/lib/extraction/commit-schema";
import {
  AnalysisReceiptError,
  verifyAnalysisReceipt,
} from "@/lib/extraction/analysis-receipt";
import { getWorkIntentTokenSecret } from "@/lib/work-intent/context";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 60;

const requestSchema = z.object({
  items: commitItemsPayloadSchema,
  analysisReceipt: z.string().min(1).max(65_536),
  rawText: z.string().trim().min(1).max(100_000),
});

export async function POST(req: Request) {
  try {
    // Tác giả = user đang đăng nhập (không nhận từ client nữa).
    const me = await getCurrentUser();
    if (!me || !me.active) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const parsed = requestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Danh sách tri thức không hợp lệ.", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    verifyAnalysisReceipt({
      token: parsed.data.analysisReceipt,
      userId: me.id,
      items: parsed.data.items,
      document: { kind: "paste", rawText: parsed.data.rawText },
      secret: getWorkIntentTokenSecret(),
    });

    const saved = await commit(parsed.data.items, {
      authoredBy: me.id,
      teamId: me.teamId,
      // Fact capture công bố đúng source_span đã preview, không phát tán toàn bộ
      // email/chat xung quanh. Muốn giữ full context phải dùng kho nguồn private.
      visibility: "org",
      rawSourceText: parsed.data.rawText,
    });
    return NextResponse.json({ saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi không xác định";
    if (e instanceof StaleReconciliationError) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (e instanceof AnalysisReceiptError) {
      return NextResponse.json(
        { error: `${msg} Vui lòng phân tích lại trước khi lưu.` },
        { status: e.code === "expired" || e.code === "mismatch" ? 409 : 400 },
      );
    }
    if (e instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Payload tri thức không hợp lệ.", details: e.issues },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
