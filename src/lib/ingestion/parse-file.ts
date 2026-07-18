/**
 * Trích text thô từ file upload (PDF text-layer / DOCX / text).
 * Bản GỌN cho demo: chỉ trả về chuỗi text để đổ vào luồng capture hiện có.
 * KHÔNG có raw-context lane / ACL / OCR ảnh / segments.
 */
import path from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8MB
const MAX_CHARS = 60_000;
const TEXT_EXT = new Set([".txt", ".md", ".markdown", ".csv", ".log"]);

function normalize(value: string): string {
  return value
    .normalize("NFC")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function isPdf(bytes: Buffer): boolean {
  return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
}

function assertSize(text: string) {
  if (!text.trim()) throw new Error("Không trích được nội dung chữ từ tài liệu.");
  if (text.length > MAX_CHARS) {
    throw new Error(
      `Tài liệu dài ${text.length.toLocaleString("vi-VN")} ký tự, vượt giới hạn ${MAX_CHARS.toLocaleString("vi-VN")}. Hãy tách nhỏ.`,
    );
  }
}

export type ParsedFile = {
  name: string;
  method: string;
  text: string;
};

export async function parseUploadedFile(file: File): Promise<ParsedFile> {
  if (file.size <= 0) throw new Error("File rỗng.");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `File lớn ${Math.ceil(file.size / 1024 / 1024)} MB, vượt giới hạn ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = path.extname(file.name).toLowerCase();
  const name = path.basename(file.name, ext) || file.name;

  // PDF — chỉ đọc text-layer (không OCR ảnh scan).
  if (isPdf(bytes)) {
    const parser = new PDFParse({ data: new Uint8Array(bytes) });
    try {
      const result = await parser.getText();
      const text = normalize(
        result.pages
          .map((p) => normalize(p.text))
          .filter(Boolean)
          .join("\n\n"),
      );
      if (text.replace(/\s/g, "").length < 40) {
        throw new Error(
          "PDF này gần như không có text (có thể là bản scan). Hãy dán nội dung trực tiếp.",
        );
      }
      assertSize(text);
      return { name, method: "pdf-parse", text };
    } finally {
      await parser.destroy();
    }
  }

  // DOCX — mammoth.
  const isDocx =
    ext === ".docx" ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (isDocx) {
    try {
      const result = await mammoth.extractRawText({ buffer: bytes });
      const text = normalize(result.value);
      assertSize(text);
      return { name, method: "mammoth", text };
    } catch {
      throw new Error("File DOCX không hợp lệ hoặc đã bị hỏng.");
    }
  }

  // Text thuần.
  const isText =
    file.type.startsWith("text/") || TEXT_EXT.has(ext) || (!file.type && !bytes.includes(0));
  if (isText) {
    const text = normalize(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
    assertSize(text);
    return { name, method: "utf8-text", text };
  }

  throw new Error(".doc cũ chưa hỗ trợ — hãy dùng PDF, DOCX, hoặc TXT/Markdown.");
}
