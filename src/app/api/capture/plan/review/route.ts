import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import {
  currentActorFromUser,
  getWorkIntentRoster,
  getWorkIntentTokenSecret,
} from "@/lib/work-intent/context";
import { reviewPlan } from "@/lib/work-intent/review";
import {
  createReviewToken,
  verifyReviewToken,
} from "@/lib/work-intent/token";

export const runtime = "nodejs";
export const maxDuration = 120;

const requestSchema = z.object({
  proposal: z.string().trim().min(10).max(12_000),
});

export async function POST(req: Request) {
  try {
    const me = await getCurrentUser();
    if (!me) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const parsed = requestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Kế hoạch cần có ít nhất 10 ký tự và không quá 12.000 ký tự." },
        { status: 400 },
      );
    }

    const actor = currentActorFromUser(me);
    const roster = await getWorkIntentRoster();
    const bundle = await reviewPlan({
      proposalText: parsed.data.proposal,
      actor,
      roster,
    });
    const secret = getWorkIntentTokenSecret();
    const reviewToken = createReviewToken({
      userId: me.id,
      proposalText: parsed.data.proposal,
      review: bundle.review,
      secret,
    });
    const claims = verifyReviewToken({
      token: reviewToken,
      userId: me.id,
      proposalText: parsed.data.proposal,
      secret,
    });

    return NextResponse.json({
      reviewToken,
      review: bundle.review,
      evidence: bundle.evidence,
      expiresAt: new Date(claims.exp * 1_000).toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lỗi không xác định";
    const isRate = /429|quota|rate/i.test(message);
    return NextResponse.json(
      {
        error: isRate
          ? "Hệ thống đang bận do giới hạn Gemini. Vui lòng đợi rồi kiểm tra lại kế hoạch."
          : message,
      },
      { status: isRate ? 429 : 500 },
    );
  }
}
