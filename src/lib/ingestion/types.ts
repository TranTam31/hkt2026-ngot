import { z } from "zod";

export const SOURCE_KINDS = ["text", "pdf", "docx", "image"] as const;
export const sourceKindSchema = z.enum(SOURCE_KINDS);
export type SourceKind = z.infer<typeof sourceKindSchema>;

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_SOURCE_CHARS = 100_000;
export const MAX_PDF_PAGES = 30;
export const MAX_SOURCE_CHUNKS = 12;
export const SOURCE_CHUNK_CHARS = 10_000;
export const MAX_CONTEXT_CHUNKS = 48;
export const MAX_CONTEXT_CHUNK_CHARS = 3_200;

export const sourceLocatorSchema = z
  .object({
    page: z.number().int().positive().optional(),
    chunk: z.number().int().positive().optional(),
    section: z.string().max(200).optional(),
  })
  .passthrough();

export type SourceLocator = z.infer<typeof sourceLocatorSchema>;

export type SourceSegment = {
  text: string;
  locator: SourceLocator;
};

export type ParsedSource = {
  name: string;
  kind: SourceKind;
  mimeType: string;
  originalFilename: string | null;
  byteSize: number;
  /** SHA-256 của bytes gốc; với text paste là SHA-256 của text đã normalize. */
  originalHash: string;
  /** SHA-256 của extractedText đã normalize, dùng audit parser/OCR output. */
  contentHash: string;
  extractedText: string;
  extractionMethod: string;
  segments: SourceSegment[];
};

export const documentContextChunkSchema = z
  .object({
    ordinal: z.number().int().positive().max(MAX_CONTEXT_CHUNKS),
    text: z.string().trim().min(1).max(MAX_CONTEXT_CHUNK_CHARS),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    locator: sourceLocatorSchema,
    // Embedding null chỉ khi Gemini tạm lỗi; raw evidence vẫn được giữ để retry.
    embedding: z.array(z.number().finite()).length(768).nullable(),
  })
  .strict();

// Metadata được trả về sau analyze và gửi lại khi commit.
// Backend vẫn hash lại extractedText để phát hiện payload hỏng/tamper.
export const documentCommitInputSchema = z.object({
  documentId: z.string().uuid().nullable().default(null),
  name: z.string().trim().min(1).max(200),
  kind: sourceKindSchema,
  mimeType: z.string().trim().min(1).max(200),
  originalFilename: z.string().trim().max(255).nullable().default(null),
  byteSize: z.number().int().nonnegative().max(MAX_UPLOAD_BYTES),
  originalHash: z.string().regex(/^[a-f0-9]{64}$/),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  extractedText: z.string().trim().min(1).max(MAX_SOURCE_CHARS),
  extractionMethod: z.string().trim().min(1).max(100),
  sourceChannel: z.string().trim().min(1).max(100).default("manual"),
  chunks: z.array(documentContextChunkSchema).max(MAX_CONTEXT_CHUNKS),
  indexingError: z.string().trim().min(1).max(500).nullable().default(null),
});

export type DocumentCommitInput = z.infer<typeof documentCommitInputSchema>;
