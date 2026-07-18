import { createHash } from "node:crypto";
import {
  MAX_CONTEXT_CHUNKS,
  MAX_CONTEXT_CHUNK_CHARS,
} from "./types";

export const CONTEXT_CHUNK_TARGET_CHARS = 2_400;
export const CONTEXT_CHUNK_MAX_CHARS = MAX_CONTEXT_CHUNK_CHARS;

export type ContextChunkDraft = {
  ordinal: number;
  text: string;
  contentHash: string;
  locator: Record<string, unknown>;
};

export type PreparedContextChunk = ContextChunkDraft & {
  embedding: number[] | null;
};

export type PreparedContext = {
  chunks: PreparedContextChunk[];
  indexed: boolean;
  indexingError: string | null;
};

type TextPart = { text: string; start: number; end: number };

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function pageAt(text: string, offset: number): number | null {
  const prefix = text.slice(0, offset);
  const matches = [...prefix.matchAll(/\[Trang\s+(\d+)\]/gi)];
  const last = matches.at(-1)?.[1];
  return last ? Number(last) : null;
}

function splitOversizedPart(part: TextPart): TextPart[] {
  if (part.text.length <= CONTEXT_CHUNK_MAX_CHARS) return [part];
  const pieces: TextPart[] = [];
  let localStart = 0;
  while (localStart < part.text.length) {
    let localEnd = Math.min(
      localStart + CONTEXT_CHUNK_TARGET_CHARS,
      part.text.length,
    );
    if (localEnd < part.text.length) {
      const breakAt = Math.max(
        part.text.lastIndexOf("\n", localEnd),
        part.text.lastIndexOf(". ", localEnd),
        part.text.lastIndexOf("; ", localEnd),
      );
      if (breakAt > localStart + Math.floor(CONTEXT_CHUNK_TARGET_CHARS * 0.6)) {
        localEnd = breakAt + 1;
      }
    }
    const raw = part.text.slice(localStart, localEnd);
    const leading = raw.length - raw.trimStart().length;
    const trailing = raw.length - raw.trimEnd().length;
    const clean = raw.trim();
    if (clean) {
      pieces.push({
        text: clean,
        start: part.start + localStart + leading,
        end: part.start + localEnd - trailing,
      });
    }
    localStart = localEnd;
  }
  return pieces;
}

function paragraphParts(text: string): TextPart[] {
  const rawParts = text.split(/\n{2,}/);
  const parts: TextPart[] = [];
  let cursor = 0;
  for (const raw of rawParts) {
    const found = text.indexOf(raw, cursor);
    if (found < 0) continue;
    cursor = found + raw.length;
    const leading = raw.length - raw.trimStart().length;
    const trailing = raw.length - raw.trimEnd().length;
    const clean = raw.trim();
    if (!clean) continue;
    parts.push(
      ...splitOversizedPart({
        text: clean,
        start: found + leading,
        end: found + raw.length - trailing,
      }),
    );
  }
  return parts;
}

/** Chia deterministic để commit có thể audit lại đúng char range của nguồn. */
export function buildContextChunkDrafts(textInput: string): ContextChunkDraft[] {
  const text = textInput.trim();
  if (!text) return [];
  const parts = paragraphParts(text);
  const grouped: TextPart[] = [];
  let current: TextPart | null = null;

  const flush = () => {
    if (current) grouped.push(current);
    current = null;
  };

  for (const part of parts) {
    if (!current) {
      current = { ...part };
      continue;
    }
    const joined: string = `${current.text}\n\n${part.text}`;
    if (joined.length > CONTEXT_CHUNK_MAX_CHARS) {
      flush();
      current = { ...part };
    } else {
      current = { text: joined, start: current.start, end: part.end };
      if (joined.length >= CONTEXT_CHUNK_TARGET_CHARS) flush();
    }
  }
  flush();

  if (grouped.length > MAX_CONTEXT_CHUNKS) {
    throw new Error(
      `Nguồn tạo ra ${grouped.length} context chunks, vượt giới hạn ${MAX_CONTEXT_CHUNKS}. Hãy tách nguồn nhỏ hơn.`,
    );
  }

  return grouped.map((part, index) => {
    // Bao gồm marker nằm ngay đầu chunk, đồng thời vẫn kế thừa marker gần nhất
    // từ phần trước của tài liệu.
    const page = pageAt(text, Math.min(part.end, part.start + 80));
    return {
      ordinal: index + 1,
      text: part.text,
      contentHash: sha256(part.text),
      locator: {
        chunk: index + 1,
        start_char: part.start,
        end_char: part.end,
        ...(page ? { page } : {}),
      },
    };
  });
}

/**
 * Indexing được fail-soft: nguồn vẫn được lưu riêng tư nếu embedding tạm lỗi;
 * processing_state=failed cho phép job sau retry mà không mất dữ liệu gốc.
 */
export async function prepareContextChunks(text: string): Promise<PreparedContext> {
  const drafts = buildContextChunkDrafts(text);
  if (drafts.length === 0) return { chunks: [], indexed: true, indexingError: null };
  try {
    const { embedMany } = await import("@/lib/gemini/embed");
    const embeddings = await embedMany(drafts.map((chunk) => chunk.text));
    return {
      chunks: drafts.map((chunk, index) => ({
        ...chunk,
        embedding: embeddings[index],
      })),
      indexed: true,
      indexingError: null,
    };
  } catch (error) {
    // Không trả raw provider error về client/receipt vì có thể chứa metadata nội
    // bộ. Chi tiết chỉ nên đi vào server logs có kiểm soát.
    void error;
    return {
      chunks: drafts.map((chunk) => ({ ...chunk, embedding: null })),
      indexed: false,
      indexingError: "embedding_failed",
    };
  }
}

export function inferSourceChannel(input: {
  name: string;
  extractedText: string;
}): string {
  const sample = `${input.name}\n${input.extractedText.slice(0, 4_000)}`;
  if (/^(from|to|subject|cc|sent):/im.test(sample) || /\bemail\b/i.test(input.name)) {
    return "email";
  }
  if (/\b(slack|discord|teams|telegram|zalo|messenger|chat|tin nhắn|hội thoại)\b/i.test(sample)) {
    return "chat";
  }
  if (/\b(biên bản|meeting|minutes|cuộc họp|họp)\b/i.test(input.name)) {
    return "meeting";
  }
  return "manual";
}
