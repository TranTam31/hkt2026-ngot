import { createHash } from "node:crypto";
import { getRoster } from "@/lib/db/queries";
import { extract } from "@/lib/extraction/extract";
import { reconcile, type ReconciledItem } from "@/lib/extraction/reconcile";
import type { ExtractedItem } from "@/lib/extraction/schema";
import type { RetrievalViewerId } from "@/lib/rag/access";
import {
  MAX_SOURCE_CHUNKS,
  SOURCE_CHUNK_CHARS,
  type ParsedSource,
  type SourceLocator,
  type SourceSegment,
} from "./types";

type SourceChunk = SourceSegment & { locator: SourceLocator & { chunk: number } };

function splitLongText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const paragraphs = text.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };

  for (const paragraph of paragraphs) {
    if (paragraph.length > maxChars) {
      flush();
      for (let start = 0; start < paragraph.length; start += maxChars) {
        chunks.push(paragraph.slice(start, start + maxChars).trim());
      }
      continue;
    }
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (next.length > maxChars) flush();
    current = current ? `${current}\n\n${paragraph}` : paragraph;
  }
  flush();
  return chunks.filter(Boolean);
}

function buildChunks(segments: SourceSegment[]): SourceChunk[] {
  const chunks: SourceChunk[] = [];
  for (const segment of segments) {
    for (const text of splitLongText(segment.text, SOURCE_CHUNK_CHARS)) {
      chunks.push({
        text,
        locator: { ...segment.locator, chunk: chunks.length + 1 },
      });
    }
  }
  if (chunks.length > MAX_SOURCE_CHUNKS) {
    throw new Error(
      `Tài liệu tạo ra ${chunks.length} phần xử lý, vượt giới hạn ${MAX_SOURCE_CHUNKS}. Hãy tách tài liệu nhỏ hơn.`,
    );
  }
  return chunks;
}

async function mapWithConcurrency<T, R>(
  values: T[],
  limit: number,
  mapper: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  const output = new Array<R>(values.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, values.length) }, async () => {
      while (cursor < values.length) {
        const index = cursor++;
        output[index] = await mapper(values[index], index);
      }
    }),
  );
  return output;
}

function dedupeCandidates(items: ExtractedItem[]): ExtractedItem[] {
  const seen = new Set<string>();
  const out: ExtractedItem[] = [];
  for (const item of items) {
    const canonical = [item.type, item.title, item.body]
      .join("\n")
      .normalize("NFC")
      .toLocaleLowerCase("vi")
      .replace(/\s+/g, " ")
      .trim();
    const key = createHash("sha256").update(canonical).digest("hex");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** Parse/OCR đã hoàn tất → dùng CHUNG extract() + reconcile() của hệ thống. */
export async function analyzeParsedSource(
  source: ParsedSource,
  viewerId: RetrievalViewerId,
  sourceDocumentId: string | null = null,
): Promise<ReconciledItem[]> {
  const chunks = buildChunks(source.segments);
  const roster = await getRoster();
  const groups = await mapWithConcurrency(chunks, 2, async (chunk) => {
    // Locator là metadata riêng; không trộn nhãn tổng hợp như "[Trang 1]" vào
    // input vì source_span phải là đoạn có thật trong tài liệu gốc.
    const extracted = await extract(chunk.text, roster);
    return extracted.map((item) => ({
      ...item,
      attributes: {
        ...item.attributes,
        source_name: source.name,
        source_kind: source.kind,
        source_locator: chunk.locator,
      },
    }));
  });

  const candidates = dedupeCandidates(groups.flat());
  if (candidates.length > 80) {
    throw new Error(
      `Tài liệu tạo ra ${candidates.length} mẩu tri thức, vượt giới hạn 80. Hãy tách tài liệu nhỏ hơn.`,
    );
  }
  if (candidates.length === 0) return [];
  // Candidate ở màn document chỉ trở thành knowledge org khi người dùng bấm
  // công bố. Global reconcile vì vậy org-only; viewerId thật chỉ dùng để đọc
  // lineage của chính source document đang cập nhật.
  return reconcile(candidates, null, sourceDocumentId, viewerId);
}
