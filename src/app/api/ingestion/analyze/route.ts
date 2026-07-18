import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { analyzeParsedSource } from "@/lib/ingestion/analyze";
import type { DocumentCommitInput } from "@/lib/ingestion/types";
import { parsePlainText, parseUploadedFile } from "@/lib/ingestion/parse";
import { getDocumentVersionPlan } from "@/lib/ingestion/queries";
import { SourceDocumentAccessError } from "@/lib/ingestion/access";
import {
  inferSourceChannel,
  prepareContextChunks,
} from "@/lib/ingestion/context-chunks";
import { createAnalysisReceipt } from "@/lib/extraction/analysis-receipt";
import { getWorkIntentTokenSecret } from "@/lib/work-intent/context";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const me = await getCurrentUser();
    if (!me || !me.active) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const form = await req.formData();
    const sourceName = String(form.get("sourceName") ?? "").trim();
    const documentIdRaw = String(form.get("documentId") ?? "").trim();
    const documentId = documentIdRaw
      ? z.string().uuid().parse(documentIdRaw)
      : null;
    const text = String(form.get("text") ?? "");
    const fileValue = form.get("file");

    const parsed =
      fileValue instanceof File && fileValue.size > 0
        ? await parseUploadedFile(fileValue, sourceName)
        : parsePlainText(text, sourceName || "Văn bản nhập trực tiếp");

    const plan = await getDocumentVersionPlan(
      documentId,
      parsed.originalHash,
      parsed.contentHash,
      me.id,
    );
    if (plan.document) parsed.name = plan.document.name;

    const source: DocumentCommitInput = {
      documentId,
      name: parsed.name,
      kind: parsed.kind,
      mimeType: parsed.mimeType,
      originalFilename: parsed.originalFilename,
      byteSize: parsed.byteSize,
      originalHash: parsed.originalHash,
      contentHash: parsed.contentHash,
      extractedText: parsed.extractedText,
      extractionMethod: parsed.extractionMethod,
      sourceChannel: inferSourceChannel(parsed),
      chunks: [],
      indexingError: null,
    };

    if (plan.exactVersion) {
      return NextResponse.json({
        reconciled: [],
        source,
        plan,
        exactDuplicate: true,
      });
    }

    // Knowledge được promote từ document sẽ là org; không reuse/supersede private.
    const [reconciled, preparedContext] = await Promise.all([
      analyzeParsedSource(parsed, me.id, documentId),
      prepareContextChunks(parsed.extractedText),
    ]);
    source.chunks = preparedContext.chunks;
    source.indexingError = preparedContext.indexingError;
    const analysisReceipt = createAnalysisReceipt({
      userId: me.id,
      items: reconciled.map((entry) => ({
        item: entry.item,
        embedding: entry.embedding,
        verdict: entry.verdict,
        targetId: entry.targetId,
      })),
      document: source,
      secret: getWorkIntentTokenSecret(),
    });
    return NextResponse.json({
      reconciled,
      source,
      plan,
      exactDuplicate: false,
      analysisReceipt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lỗi không xác định";
    if (error instanceof SourceDocumentAccessError) {
      // 404 cho cả ID không tồn tại lẫn không có quyền để tránh document enumeration.
      return NextResponse.json({ error: message }, { status: 404 });
    }
    const isRate = /429|quota|rate/i.test(message);
    const isTooLarge = /vượt giới hạn|tách (file|tài liệu)/i.test(message);
    return NextResponse.json(
      {
        error: isRate
          ? "Gemini đang giới hạn lượt gọi. Hệ thống đã tự thử lại; vui lòng chờ khoảng 30 giây rồi thử tiếp."
          : message,
      },
      { status: isRate ? 429 : isTooLarge ? 413 : 422 },
    );
  }
}
