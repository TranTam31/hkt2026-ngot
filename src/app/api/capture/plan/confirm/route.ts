import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { ResolutionSchema } from "@/lib/work-intent/contracts";
import { getWorkIntentTokenSecret } from "@/lib/work-intent/context";
import { evaluateConfirmationGate } from "@/lib/work-intent/gate";
import {
  WorkIntentTokenError,
  createConfirmationToken,
  verifyConfirmationToken,
  verifyReviewToken,
} from "@/lib/work-intent/token";

export const runtime = "nodejs";
export const maxDuration = 30;

const requestSchema = z.object({
  proposal: z.string().trim().min(10).max(12_000),
  reviewToken: z.string().min(1).max(200_000),
  resolutions: z.array(ResolutionSchema).max(24),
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
        { error: "Payload xác nhận không hợp lệ." },
        { status: 400 },
      );
    }

    const secret = getWorkIntentTokenSecret();
    const reviewClaims = verifyReviewToken({
      token: parsed.data.reviewToken,
      userId: me.id,
      proposalText: parsed.data.proposal,
      secret,
    });
    const gate = evaluateConfirmationGate(
      reviewClaims.review,
      parsed.data.resolutions,
    );
    if (!gate.ready) {
      return NextResponse.json(
        { ready: false, missing: gate.missing },
        { status: 409 },
      );
    }

    const confirmationToken = createConfirmationToken({
      reviewToken: parsed.data.reviewToken,
      userId: me.id,
      proposalText: parsed.data.proposal,
      resolutions: parsed.data.resolutions,
      secret,
    });
    const confirmationClaims = verifyConfirmationToken({
      confirmationToken,
      userId: me.id,
      proposalText: parsed.data.proposal,
      secret,
    });

    return NextResponse.json({
      ready: true,
      confirmationToken,
      missing: [],
      expiresAt: new Date(confirmationClaims.exp * 1_000).toISOString(),
    });
  } catch (error) {
    if (error instanceof WorkIntentTokenError) {
      return NextResponse.json(
        { ready: false, error: error.message },
        { status: tokenErrorStatus(error) },
      );
    }
    const message = error instanceof Error ? error.message : "Lỗi không xác định";
    return NextResponse.json({ ready: false, error: message }, { status: 500 });
  }
}
