import { z } from "zod";
import { extractedItemSchema } from "@/lib/extraction/schema";
import { EMBED_DIM } from "@/lib/gemini/config";

const optionalUrlSchema = z
  .string()
  .trim()
  .max(2_000, "Link nguồn quá dài.")
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "Link nguồn phải bắt đầu bằng http:// hoặc https://.");

const optionalDateSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return !value;
      const date = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    },
    "Ngày hiệu lực phải có dạng YYYY-MM-DD.",
  )
  .refine(
    (value) => !value || value <= new Date().toISOString().slice(0, 10),
    "MVP chưa hỗ trợ lên lịch: ngày hiệu lực không được ở tương lai.",
  );

export const curationSourceSchema = z.object({
  rawText: z
    .string()
    .trim()
    .min(20, "Nội dung nguồn cần ít nhất 20 ký tự.")
    .max(50_000, "Nội dung nguồn tối đa 50.000 ký tự."),
  sourceTitle: z
    .string()
    .trim()
    .min(3, "Tên nguồn cần ít nhất 3 ký tự.")
    .max(200, "Tên nguồn tối đa 200 ký tự."),
  sourceLink: optionalUrlSchema.default(""),
  domain: z
    .string()
    .trim()
    .min(2, "Lĩnh vực cần ít nhất 2 ký tự.")
    .max(100, "Lĩnh vực tối đa 100 ký tự."),
  effectiveDate: optionalDateSchema.default(""),
  tags: z
    .array(z.string().trim().min(1).max(50))
    .max(10, "Tối đa 10 nhãn.")
    .default([]),
  authorId: z.string().uuid("Người xác nhận không hợp lệ."),
});

const commitItemSchema = z.object({
  item: extractedItemSchema,
  embedding: z
    .array(z.number().finite())
    .length(EMBED_DIM, `Embedding phải có đúng ${EMBED_DIM} chiều.`),
  verdict: z.enum(["new", "duplicate", "supersedes", "relates_to"]),
  targetId: z.string().uuid().nullable(),
  approvalToken: z
    .string()
    .regex(/^\d{13}\.[A-Za-z0-9_-]{43}$/, "Phiên duyệt không hợp lệ."),
});

export const curationAnalyzeSchema = curationSourceSchema;

export const curationCommitSchema = curationSourceSchema.extend({
  items: z
    .array(commitItemSchema)
    .min(1, "Chưa chọn tri thức nào để lưu.")
    .max(100, "Mỗi lần chỉ được xuất bản tối đa 100 mẩu tri thức."),
});

export type CurationSourceInput = z.infer<typeof curationSourceSchema>;

export function firstValidationError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Dữ liệu không hợp lệ.";
}
