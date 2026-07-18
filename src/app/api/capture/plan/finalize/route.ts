import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import {
  currentActorFromUser,
  getWorkIntentTokenSecret,
} from "@/lib/work-intent/context";
import {
  EmptyFinalCommitmentError,
  UnconfirmedWorkIntentError,
  finalizeWorkIntent,
} from "@/lib/work-intent/finalize";
import {
  WorkIntentTokenError,
  verifyConfirmationToken,
} from "@/lib/work-intent/token";

export const runtime = "nodejs";
export const maxDuration = 120;

const requestSchema = z.object({
  proposal: z.string().trim().min(10).max(12_000),
  confirmationToken: z.string().min(1).max(200_000),
  // Chấp nhận field legacy nhưng không dùng; nội dung được khóa theo proposal đã ký.
  finalText: z.string().trim().min(10).max(12_000).optional(),
});

function tokenErrorStatus(error: WorkIntentTokenError): number {
  if (error.code === "expired") return 410;
  if (error.code === "not_ready" || error.code === "mismatch") return 409;
  return 400;
}

export async function POST(req: Request) {
  try {
    const me = await getCurrentUser();
    if (!me) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const parsed = requestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Phần chốt việc hoặc token xác nhận không hợp lệ." },
        { status: 400 },
      );
    }

    const secret = getWorkIntentTokenSecret();
    const claims = verifyConfirmationToken({
      confirmationToken: parsed.data.confirmationToken,
      userId: me.id,
      proposalText: parsed.data.proposal,
      secret,
    });
    const result = await finalizeWorkIntent({
      proposalText: parsed.data.proposal,
      finalText: parsed.data.proposal,
      review: claims.review,
      resolutions: claims.resolutions,
      actor: currentActorFromUser(me),
    });

    return NextResponse.json({
      workflowId: result.workflowId,
      intentId: result.intentId,
      saved: result.saved,
      alreadyFinalized: result.alreadyFinalized,
    });
  } catch (error) {
    if (error instanceof WorkIntentTokenError) {
      return NextResponse.json(
        { error: error.message },
        { status: tokenErrorStatus(error) },
      );
    }
    if (error instanceof EmptyFinalCommitmentError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    if (error instanceof UnconfirmedWorkIntentError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : "Lỗi không xác định";
    const isRate = /429|quota|rate/i.test(message);
    return NextResponse.json(
      {
        error: isRate
          ? "Hệ thống đang bận do giới hạn Gemini. Bản xác nhận vẫn còn hiệu lực; vui lòng thử chốt lại sau."
          : message,
      },
      { status: isRate ? 429 : 500 },
    );
  }
}
