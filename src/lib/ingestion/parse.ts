import { createHash } from "node:crypto";
import path from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { extractTextWithGemini } from "./ocr";
import {
  MAX_PDF_PAGES,
  MAX_SOURCE_CHARS,
  MAX_UPLOAD_BYTES,
  type ParsedSource,
  type SourceKind,
  type SourceSegment,
} from "./types";

const TEXT_EXTENSIONS = new Set([".txt", ".md", ".markdown", ".csv", ".log"]);
const IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

function normalizeText(value: string): string {
  return value
    .normalize("NFC")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function hashText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function hashBytes(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function cleanSourceName(value: string): string {
  const clean = value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return "Tài liệu chưa đặt tên";
  return clean.slice(0, 200);
}

function assertTextSize(text: string) {
  if (!text.trim()) {
    throw new Error("Không trích xuất được nội dung chữ từ tài liệu.");
  }
  if (text.length > MAX_SOURCE_CHARS) {
    throw new Error(
      `Tài liệu có ${text.length.toLocaleString("vi-VN")} ký tự, vượt giới hạn ${MAX_SOURCE_CHARS.toLocaleString("vi-VN")}. Hãy tách thành nhiều tài liệu nhỏ hơn.`,
    );
  }
}

function isPdf(bytes: Buffer) {
  return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
}

function isPng(bytes: Buffer) {
  return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
}

function isJpeg(bytes: Buffer) {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isGif(bytes: Buffer) {
  const sig = bytes.subarray(0, 6).toString("ascii");
  return sig === "GIF87a" || sig === "GIF89a";
}

function isWebp(bytes: Buffer) {
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  );
}

function hasLegacyDocSignature(bytes: Buffer) {
  const sig = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  return bytes.length >= sig.length && bytes.subarray(0, sig.length).equals(sig);
}

function sniffImageMime(bytes: Buffer): string | null {
  if (isPng(bytes)) return "image/png";
  if (isJpeg(bytes)) return "image/jpeg";
  if (isGif(bytes)) return "image/gif";
  if (isWebp(bytes)) return "image/webp";
  return null;
}

function buildParsed(input: {
  name: string;
  kind: SourceKind;
  mimeType: string;
  originalFilename: string | null;
  byteSize: number;
  originalHash?: string;
  text: string;
  extractionMethod: string;
  segments?: SourceSegment[];
}): ParsedSource {
  const extractedText = normalizeText(input.text);
  assertTextSize(extractedText);
  return {
    name: cleanSourceName(input.name),
    kind: input.kind,
    mimeType: input.mimeType,
    originalFilename: input.originalFilename,
    byteSize: input.byteSize,
    originalHash: input.originalHash ?? hashText(extractedText),
    contentHash: hashText(extractedText),
    extractedText,
    extractionMethod: input.extractionMethod,
    segments:
      input.segments?.filter((s) => s.text.trim()).map((s) => ({
        text: normalizeText(s.text),
        locator: s.locator,
      })) ?? [{ text: extractedText, locator: {} }],
  };
}

export function parsePlainText(text: string, name = "Văn bản nhập trực tiếp"): ParsedSource {
  const normalized = normalizeText(text);
  return buildParsed({
    name,
    kind: "text",
    mimeType: "text/plain",
    originalFilename: null,
    byteSize: Buffer.byteLength(normalized, "utf8"),
    text: normalized,
    extractionMethod: "plain-text",
  });
}

async function parsePdf(bytes: Buffer, file: File, name: string): Promise<ParsedSource> {
  const originalHash = hashBytes(bytes);
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    const result = await parser.getText();
    if (result.total > MAX_PDF_PAGES) {
      throw new Error(
        `PDF có ${result.total} trang, vượt giới hạn ${MAX_PDF_PAGES} trang. Hãy tách file trước khi nhập.`,
      );
    }

    const pages = result.pages
      .map((page) => ({ text: normalizeText(page.text), locator: { page: page.num } }))
      .filter((page) => page.text.length > 0);
    const localText = pages
      .map((page) => `[Trang ${page.locator.page}]\n${page.text}`)
      .join("\n\n");

    // PDF scan thường gần như không có text layer; dùng Gemini multimodal làm OCR.
    if (localText.replace(/\s/g, "").length < Math.max(80, result.total * 20)) {
      const ocrText = await extractTextWithGemini(bytes, "application/pdf");
      return buildParsed({
        name,
        kind: "pdf",
        mimeType: "application/pdf",
        originalFilename: file.name,
        byteSize: file.size,
        originalHash,
        text: ocrText,
        extractionMethod: "gemini-ocr-pdf",
      });
    }

    return buildParsed({
      name,
      kind: "pdf",
      mimeType: "application/pdf",
      originalFilename: file.name,
      byteSize: file.size,
      originalHash,
      text: localText,
      extractionMethod: "pdf-parse",
      segments: pages,
    });
  } finally {
    await parser.destroy();
  }
}

export async function parseUploadedFile(file: File, sourceName?: string): Promise<ParsedSource> {
  if (file.size <= 0) throw new Error("File rỗng.");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `File lớn ${Math.ceil(file.size / 1024 / 1024)} MB, vượt giới hạn ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const originalHash = hashBytes(bytes);
  const ext = path.extname(file.name).toLowerCase();
  const name = sourceName?.trim() || path.basename(file.name, ext) || file.name;

  if (hasLegacyDocSignature(bytes) || ext === ".doc") {
    throw new Error("Định dạng Word .doc cũ chưa được hỗ trợ. Hãy lưu lại thành .docx hoặc PDF.");
  }

  if (isPdf(bytes)) return parsePdf(bytes, file, name);

  const imageMime = sniffImageMime(bytes);
  if (imageMime) {
    const text = await extractTextWithGemini(bytes, imageMime);
    return buildParsed({
      name,
      kind: "image",
      mimeType: imageMime,
      originalFilename: file.name,
      byteSize: file.size,
      originalHash,
      text,
      extractionMethod: "gemini-ocr-image",
    });
  }

  const claimsDocx =
    ext === ".docx" ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (claimsDocx) {
    try {
      const result = await mammoth.extractRawText({ buffer: bytes });
      return buildParsed({
        name,
        kind: "docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        originalFilename: file.name,
        byteSize: file.size,
        originalHash,
        text: result.value,
        extractionMethod: "mammoth",
      });
    } catch {
      throw new Error("File DOCX không hợp lệ hoặc đã bị hỏng.");
    }
  }

  const claimsText =
    file.type.startsWith("text/") ||
    TEXT_EXTENSIONS.has(ext) ||
    (!file.type && !bytes.includes(0));
  if (claimsText) {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    return buildParsed({
      name,
      kind: "text",
      mimeType: file.type || "text/plain",
      originalFilename: file.name,
      byteSize: file.size,
      originalHash,
      text,
      extractionMethod: "utf8-text",
    });
  }

  if (file.type && IMAGE_MIMES.has(file.type)) {
    throw new Error("Ảnh không hợp lệ hoặc định dạng ảnh chưa được hỗ trợ.");
  }
  throw new Error("Chỉ hỗ trợ TXT/Markdown/CSV, PDF, DOCX và ảnh PNG/JPEG/WebP/GIF.");
}
