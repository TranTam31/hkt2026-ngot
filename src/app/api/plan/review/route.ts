import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { currentActorFromUser, getWorkIntentRoster } from "@/lib/work-intent/context";
import { reviewPlan } from "@/lib/work-intent/review";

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
        { error: "Kế hoạch cần ít nhất 10 ký tự và không quá 12.000 ký tự." },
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

    return NextResponse.json(bundle);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi không xác định.";
    const is429 = /429|quota|rate/i.test(message);
    return NextResponse.json(
      { error: is429 ? "Gemini đang quá tải (429). Thử lại sau ít giây." : message },
      { status: is429 ? 429 : 500 },
    );
  }
}
