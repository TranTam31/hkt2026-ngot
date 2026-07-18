import { z } from "zod";
import { extractedItemSchema } from "./schema";

export const verdictSchema = z.enum([
  "new",
  "duplicate",
  "supersedes",
  "relates_to",
]);

export const commitItemPayloadSchema = z
  .object({
    item: extractedItemSchema,
    embedding: z.array(z.number().finite()).length(768),
    verdict: verdictSchema,
    targetId: z.string().uuid().nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.verdict === "new" && value.targetId !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["targetId"],
        message: "Item mới không được có targetId.",
      });
    }
    if (value.verdict !== "new" && value.targetId === null) {
      ctx.addIssue({
        code: "custom",
        path: ["targetId"],
        message: "Item đối chiếu phải có targetId.",
      });
    }
  });

export const commitItemsPayloadSchema = z.array(commitItemPayloadSchema).max(80);

export type CommitItemPayload = z.infer<typeof commitItemPayloadSchema>;
