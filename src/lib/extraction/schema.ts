import { z } from "zod";

// Các loại tri thức phổ biến. type là enum MỞ — cho phép LLM đề xuất loại khác.
export const KNOWN_TYPES = [
  "decision",
  "blocker",
  "status",
  "risk",
  "question",
  "action_item",
  "duplication",
  "outcome",
  "lesson",
  "policy",
  "procedure",
  "business_rule",
  "exception",
] as const;

export const RELATIONS = ["owner", "mentioned", "raised_by"] as const;

// Người liên quan trong một item. user_id NULL = chưa resolve được.
export const personSchema = z.object({
  user_id: z.string().nullable(),
  raw_name: z.string().trim().min(1),
  relation: z.enum(RELATIONS),
  resolved: z.boolean(),
});

// Một mẩu tri thức được bóc ra.
export const extractedItemSchema = z.object({
  // type là string tự do (enum mở), không giới hạn cứng vào KNOWN_TYPES.
  type: z.string().trim().min(1),
  title: z.string().trim().min(1),
  body: z.string(),
  attributes: z.record(z.string(), z.unknown()).default({}),
  people: z.array(personSchema).default([]),
  source_span: z.string().trim().min(1),
});

export const extractionResultSchema = z.object({
  items: z.array(extractedItemSchema),
});

export type ExtractedPerson = z.infer<typeof personSchema>;
export type ExtractedItem = z.infer<typeof extractedItemSchema>;
export type ExtractionResult = z.infer<typeof extractionResultSchema>;
