/**
 * Smoke test không phá dữ liệu thật:
 * - parse text/PDF/DOCX (và ảnh nếu truyền --image <path>)
 * - tạo document v1 → semantic revision 1
 * - tạo document v2 → semantic revision 2 + supersedes
 * - kiểm tra exact-document idempotency + RAG current/history
 * - chỉ cleanup đúng các UUID do script vừa tạo
 */
import "./_env";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import {
  itemLinks,
  knowledgeItem,
  sourceChunks,
  sourceDocuments,
  sourceDocumentVersions,
  users,
} from "@/lib/db/schema";
import { eq, inArray, or } from "drizzle-orm";
import { commitDocument } from "@/lib/extraction/pipeline";
import { parsePlainText, parseUploadedFile } from "@/lib/ingestion/parse";
import type { DocumentCommitInput } from "@/lib/ingestion/types";
import { buildContextChunkDrafts } from "@/lib/ingestion/context-chunks";
import { retrieveByEmbedding } from "@/lib/rag/retrieve";

function pdfBytes(text: string): Buffer {
  const escaped = text.replace(/([\\()])/g, "\\$1");
  const stream = `BT /F1 18 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let output = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(output, "latin1"));
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(output, "latin1");
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "latin1");
}

function hash(text: string) {
  return createHash("sha256").update(text.trim(), "utf8").digest("hex");
}

function documentInput(
  text: string,
  overrides: Partial<DocumentCommitInput> = {},
): DocumentCommitInput {
  const chunks = buildContextChunkDrafts(text).map((chunk) => ({
    ...chunk,
    embedding,
  }));
  return {
    documentId: null,
    name: `__ingestion_check_${Date.now()}`,
    kind: "text",
    mimeType: "text/plain",
    originalFilename: null,
    byteSize: Buffer.byteLength(text),
    originalHash: hash(text),
    contentHash: hash(text),
    extractedText: text,
    extractionMethod: "smoke-test",
    sourceChannel: "manual",
    chunks,
    indexingError: null,
    ...overrides,
  };
}

const embedding = Array.from({ length: 768 }, (_, index) => (index + 1) / 100_000);

function filePart(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
}

async function main() {
  const parsedText = parsePlainText("Quyết định dùng vendor A cho livestream.", "Text check");
  assert.match(parsedText.extractedText, /vendor A/);

  const pdf = pdfBytes("AIV source ingestion check");
  const parsedPdf = await parseUploadedFile(
    new File([filePart(pdf)], "ingestion-check.pdf", { type: "application/pdf" }),
  );
  assert.match(parsedPdf.extractedText, /AIV source ingestion check/);

  const docxPath = path.join(
    process.cwd(),
    "node_modules/mammoth/test/test-data/single-paragraph.docx",
  );
  const docx = await readFile(docxPath);
  const parsedDocx = await parseUploadedFile(
    new File([filePart(docx)], "ingestion-check.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
  );
  assert.ok(parsedDocx.extractedText.length > 0);

  const imageIndex = process.argv.indexOf("--image");
  if (imageIndex >= 0 && process.argv[imageIndex + 1]) {
    const imagePath = path.resolve(process.argv[imageIndex + 1]);
    const image = await readFile(imagePath);
    const parsedImage = await parseUploadedFile(
      new File([filePart(image)], path.basename(imagePath), { type: "image/png" }),
    );
    assert.ok(parsedImage.extractedText.length > 0);
    console.log(`image OCR ok (${parsedImage.extractedText.length} chars)`);
  }

  let documentId: string | null = null;
  const createdItemIds: string[] = [];
  try {
    const [author] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.active, true))
      .limit(1);
    assert.ok(author, "Smoke test cần ít nhất một user active.");
    const commitOptions = {
      authoredBy: author.id,
      visibility: "org" as const,
      documentVisibility: "private" as const,
    };
    const v1Text = "Quyết định hiện hành: dùng vendor A cho livestream.";
    const v1 = await commitDocument(
      [
        {
          item: {
            // Cùng một sự việc có thể đổi type khi trạng thái tiến triển.
            type: "status",
            title: "Chọn vendor livestream",
            body: "Dùng vendor A.",
            attributes: { source_locator: { chunk: 1 } },
            people: [],
            source_span: v1Text,
          },
          embedding,
          verdict: "new",
          targetId: null,
        },
      ],
      documentInput(v1Text),
      commitOptions,
    );
    documentId = v1.document.id;
    createdItemIds.push(v1.saved[0].id);
    assert.equal(v1.saved[0].revision, 1);

    const v2Text = "Cập nhật quyết định: chuyển từ vendor A sang vendor B.";
    const v2Input = documentInput(v2Text, { documentId });
    const v2 = await commitDocument(
      [
        {
          item: {
            type: "decision",
            title: "Đổi vendor livestream",
            body: "Chuyển sang vendor B.",
            attributes: { source_locator: { chunk: 1 } },
            people: [],
            source_span: v2Text,
          },
          embedding,
          verdict: "supersedes",
          targetId: v1.saved[0].id,
        },
      ],
      v2Input,
      commitOptions,
    );
    createdItemIds.push(v2.saved[0].id);
    assert.equal(v2.document.version, 2);
    assert.equal(v2.saved[0].revision, 2);
    assert.equal(v2.saved[0].action, "versioned");

    const exactRetry = await commitDocument([], v2Input, commitOptions);
    assert.equal(exactRetry.document.duplicate, true);
    assert.equal(exactRetry.document.version, 2);

    const current = await retrieveByEmbedding(embedding, 10, {
      viewerId: null,
      mode: "current",
      maxDistance: 0.01,
    });
    const history = await retrieveByEmbedding(embedding, 20, {
      viewerId: null,
      mode: "history",
      maxDistance: 0.01,
    });
    assert.ok(current.some((item) => item.id === v2.saved[0].id));
    assert.ok(!current.some((item) => item.id === v1.saved[0].id));
    assert.ok(history.some((item) => item.id === v1.saved[0].id));
    assert.ok(history.some((item) => item.id === v2.saved[0].id));

    const versions = await db
      .select({
        id: sourceDocumentVersions.id,
        version: sourceDocumentVersions.version,
        originalHash: sourceDocumentVersions.originalHash,
      })
      .from(sourceDocumentVersions)
      .where(inArray(sourceDocumentVersions.documentId, [documentId]));
    assert.deepEqual(
      versions.map((row) => row.version).sort(),
      [1, 2],
    );
    assert.ok(versions.every((row) => row.originalHash?.length === 64));

    const storedChunks = await db
      .select({
        id: sourceChunks.id,
        documentVersionId: sourceChunks.documentVersionId,
        ordinal: sourceChunks.ordinal,
        embedding: sourceChunks.embedding,
        lifecycleState: sourceChunks.lifecycleState,
      })
      .from(sourceChunks)
      .where(
        inArray(
          sourceChunks.documentVersionId,
          versions.map((row) => row.id),
        ),
      );
    assert.equal(storedChunks.length, 2);
    assert.ok(storedChunks.every((chunk) => chunk.ordinal === 1));
    assert.ok(storedChunks.every((chunk) => chunk.embedding?.length === 768));
    assert.equal(
      storedChunks.filter((chunk) => chunk.lifecycleState === "active_unverified").length,
      1,
    );
    assert.equal(
      storedChunks.filter((chunk) => chunk.lifecycleState === "superseded").length,
      1,
    );

    console.log("INGESTION CHECK OK — parsers + signed chunks + cross-type v1/v2 + canonical RAG");
  } finally {
    if (createdItemIds.length > 0) {
      await db.delete(itemLinks).where(
        or(
          inArray(itemLinks.fromId, createdItemIds),
          inArray(itemLinks.toId, createdItemIds),
        ),
      );
    }
    if (documentId) {
      await db.delete(sourceDocuments).where(inArray(sourceDocuments.id, [documentId]));
    }
    if (createdItemIds.length > 0) {
      await db.delete(knowledgeItem).where(inArray(knowledgeItem.id, createdItemIds));
    }
  }
}

main().catch((error) => {
  console.error("INGESTION CHECK FAILED", error);
  process.exitCode = 1;
});
