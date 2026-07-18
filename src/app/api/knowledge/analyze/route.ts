import { NextResponse } from "next/server";
import { analyze } from "@/lib/extraction/pipeline";
import { getActiveUserById } from "@/lib/db/queries";
import {
  curationAnalyzeSchema,
  firstValidationError,
} from "@/lib/knowledge/curation-schema";
import { signCurationCandidate } from "@/lib/knowledge/curation-signature";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const parsed = curationAnalyzeSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: firstValidationError(parsed.error) },
        { status: 400 },
      );
    }

    const expert = await getActiveUserById(parsed.data.authorId);
    if (!expert) {
      return NextResponse.json(
        { error: "Người xác nhận phải là thành viên đang hoạt động." },
        { status: 400 },
      );
    }

    const reconciled = await analyze(parsed.data.rawText, {
      sourceKind: "expert_curated",
    });
    const reviewedRelations = reconciled.map((entry) => {
      const target = entry.related.find((item) => item.id === entry.targetId);
      if (entry.verdict === "supersedes" && target && !target.canonical) {
        return {
          ...entry,
          verdict: "relates_to" as const,
          rationale:
            "Nguồn chuyên gia có nội dung mới hơn nguồn ghi nhận, nhưng không vô hiệu hóa dữ liệu lịch sử thông thường.",
        };
      }
      if (entry.verdict === "duplicate" && target && !target.canonical) {
        return {
          ...entry,
          rationale:
            "Nội dung đã từng được ghi nhận; xuất bản sẽ bổ sung sự xác nhận của chuyên gia thay vì tạo bản thường trùng lặp.",
        };
      }
      return entry;
    });
    const signed = reviewedRelations.map((entry) => {
      const candidate = {
        item: entry.item,
        embedding: entry.embedding,
        verdict: entry.verdict,
        targetId: entry.targetId,
      };
      return {
        ...entry,
        approvalToken: signCurationCandidate(parsed.data, candidate),
      };
    });
    return NextResponse.json({ reconciled: signed, expert: { name: expert.name } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lỗi không xác định";
    const isRateLimit = /429|quota|rate/i.test(message);
    return NextResponse.json(
      {
        error: isRateLimit
          ? "Hệ thống đang bận (Gemini rate limit). Vui lòng đợi khoảng 30 giây rồi thử lại."
          : message,
      },
      { status: isRateLimit ? 429 : 500 },
    );
  }
}
