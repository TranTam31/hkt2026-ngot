import { NextResponse } from "next/server";
import { commit, StaleKnowledgeError } from "@/lib/extraction/pipeline";
import { getActiveUserById } from "@/lib/db/queries";
import {
  curationCommitSchema,
  firstValidationError,
} from "@/lib/knowledge/curation-schema";
import { verifyCurationCandidate } from "@/lib/knowledge/curation-signature";
import { embed } from "@/lib/gemini/embed";
import { createHash } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const parsed = curationCommitSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: firstValidationError(parsed.error) },
        { status: 400 },
      );
    }

    const { items, ...source } = parsed.data;
    const { authorId, rawText, sourceTitle, sourceLink, ...metadata } = source;
    const expert = await getActiveUserById(authorId);
    if (!expert) {
      return NextResponse.json(
        { error: "Người xác nhận phải là thành viên đang hoạt động." },
        { status: 400 },
      );
    }

    const approvalIsValid = items.every(({ approvalToken, ...candidate }) =>
      verifyCurationCandidate(approvalToken, source, candidate),
    );
    if (!approvalIsValid) {
      return NextResponse.json(
        {
          error:
            "Phiên duyệt đã hết hạn hoặc nội dung đã bị thay đổi. Hãy phân tích lại nguồn.",
        },
        { status: 409 },
      );
    }

    const sourceWasChanged = items.some(
      ({ item }) =>
        !item.source_span.trim() || !rawText.includes(item.source_span.trim()),
    );
    if (sourceWasChanged) {
      return NextResponse.json(
        {
          error:
            "Trích nguồn không còn khớp nội dung chuyên gia đã duyệt. Hãy phân tích lại.",
        },
        { status: 400 },
      );
    }

    // Không dùng vector do browser gửi. Metadata chuyên gia cũng được nhúng để
    // câu hỏi theo lĩnh vực/tên nguồn/nhãn có thể tìm thấy item này.
    const serverItems = await Promise.all(
      items.map(async ({ item, verdict, targetId, approvalToken }) => ({
        item,
        verdict,
        targetId,
        curationApprovalId: createHash("sha256")
          .update(approvalToken)
          .digest("hex"),
        embedding: await embed(
          [
            sourceTitle,
            metadata.domain,
            metadata.tags.join(" "),
            item.title,
            item.body,
            item.source_span,
          ]
            .filter(Boolean)
            .join("\n"),
        ),
      })),
    );
    serverItems.sort((a, b) =>
      a.curationApprovalId.localeCompare(b.curationApprovalId),
    );

    const saved = await commit(serverItems, {
      authoredBy: authorId,
      teamId: expert.teamId,
      visibility: "org",
      sourceLink: sourceLink || null,
      canonical: {
        sourceTitle,
        domain: metadata.domain,
        effectiveDate: metadata.effectiveDate || null,
        tags: metadata.tags,
        verifiedBy: authorId,
      },
    });

    return NextResponse.json({
      saved,
      skippedDuplicates: items.length - saved.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lỗi không xác định";
    if (error instanceof StaleKnowledgeError) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    const isRateLimit = /429|quota|rate/i.test(message);
    return NextResponse.json(
      {
        error: isRateLimit
          ? "Hệ thống đang bận khi tạo embedding. Vui lòng đợi khoảng 30 giây rồi thử lại."
          : message,
      },
      { status: isRateLimit ? 429 : 500 },
    );
  }
}
