import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { commitItemsPayloadSchema } from "@/lib/extraction/commit-schema";
import {
  commitDocument,
  StaleReconciliationError,
} from "@/lib/extraction/pipeline";
import { documentCommitInputSchema } from "@/lib/ingestion/types";
import {
  AnalysisReceiptError,
  verifyAnalysisReceipt,
} from "@/lib/extraction/analysis-receipt";
import { getWorkIntentTokenSecret } from "@/lib/work-intent/context";
import { assertExplicitPublication } from "@/lib/ingestion/promotion-policy";

export const runtime = "nodejs";
export const maxDuration = 120;

const requestSchema = z.object({
  items: commitItemsPayloadSchema,
  document: documentCommitInputSchema,
  analysisReceipt: z.string().min(1).max(65_536),
  publishConfirmed: z.boolean().default(false),
}).superRefine((value, ctx) => {
  if (value.items.length > 0 && !value.publishConfirmed) {
    ctx.addIssue({
      code: "custom",
      path: ["publishConfirmed"],
      message: "Cần xác nhận rõ trước khi công bố candidate thành tri thức tổ chức.",
    });
  }
});

export async function POST(req: Request) {
  try {
    const me = await getCurrentUser();
    if (!me || !me.active) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const payload = requestSchema.parse(await req.json());
    assertExplicitPublication(payload.items.length, payload.publishConfirmed);
    verifyAnalysisReceipt({
      token: payload.analysisReceipt,
      userId: me.id,
      items: payload.items,
      document: payload.document,
      secret: getWorkIntentTokenSecret(),
    });
    const result = await commitDocument(payload.items, payload.document, {
      authoredBy: me.id,
      teamId: me.teamId,
      // Raw document mặc định chỉ chủ nguồn được đọc. Chỉ các candidate người
      // dùng đã chọn sau review mới được publish thành knowledge_item org.
      visibility: "org",
      documentVisibility: "private",
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lỗi không xác định";
    if (error instanceof StaleReconciliationError) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (error instanceof AnalysisReceiptError) {
      return NextResponse.json(
        { error: `${message} Vui lòng phân tích lại trước khi lưu.` },
        { status: error.code === "expired" || error.code === "mismatch" ? 409 : 400 },
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Payload lưu tài liệu không hợp lệ.", details: error.issues },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
