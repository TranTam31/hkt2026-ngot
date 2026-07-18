import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  commitItemsPayloadSchema,
  type CommitItemPayload,
} from "./commit-schema";

const TOKEN_VERSION = 1 as const;
const SHA256_RE = /^[a-f0-9]{64}$/;
const MIN_SECRET_BYTES = 32;
const DEFAULT_TTL_SECONDS = 20 * 60;

const claimsSchema = z
  .object({
    v: z.literal(TOKEN_VERSION),
    kind: z.literal("knowledge_analysis"),
    sub: z.string().uuid(),
    item_hashes: z.array(z.string().regex(SHA256_RE)).max(80),
    document_sha256: z.string().regex(SHA256_RE).nullable(),
    iat: z.number().int().nonnegative(),
    exp: z.number().int().positive(),
    jti: z.string().uuid(),
  })
  .strict();

export type AnalysisReceiptClaims = z.infer<typeof claimsSchema>;

export class AnalysisReceiptError extends Error {
  constructor(
    readonly code: "invalid" | "expired" | "mismatch",
    message: string,
  ) {
    super(message);
    this.name = "AnalysisReceiptError";
  }
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

function canonicalize(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new AnalysisReceiptError("invalid", "Payload chứa số không hữu hạn.");
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === "object") {
    const result: Record<string, JsonValue> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const child = (value as Record<string, unknown>)[key];
      if (child !== undefined) result[key] = canonicalize(child);
    }
    return result;
  }
  throw new AnalysisReceiptError("invalid", `Không thể ký kiểu ${typeof value}.`);
}

function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function sha256(value: unknown): string {
  return createHash("sha256").update(stableStringify(value), "utf8").digest("hex");
}

function secretBytes(secret: string): Buffer {
  const bytes = Buffer.from(secret, "utf8");
  if (bytes.byteLength < MIN_SECRET_BYTES) {
    throw new AnalysisReceiptError(
      "invalid",
      `Secret ký kết quả phân tích phải có ít nhất ${MIN_SECRET_BYTES} bytes.`,
    );
  }
  return bytes;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function nowSeconds(now?: Date | number): number {
  const milliseconds =
    now instanceof Date ? now.getTime() : typeof now === "number" ? now : Date.now();
  if (!Number.isFinite(milliseconds)) {
    throw new AnalysisReceiptError("invalid", "Mốc thời gian không hợp lệ.");
  }
  return Math.floor(milliseconds / 1_000);
}

function itemHash(item: CommitItemPayload): string {
  return sha256(item);
}

function sign(claims: AnalysisReceiptClaims, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const signature = createHmac("sha256", secretBytes(secret))
    .update(payload, "utf8")
    .digest("base64url");
  return `${payload}.${signature}`;
}

function decodeAndVerify(token: string, secret: string): AnalysisReceiptClaims {
  if (token.length > 65_536) {
    throw new AnalysisReceiptError("invalid", "Receipt vượt giới hạn kích thước.");
  }
  const parts = token.split(".");
  if (parts.length !== 2 || parts.some((part) => !part)) {
    throw new AnalysisReceiptError("invalid", "Receipt không đúng định dạng.");
  }
  const [payload, signature] = parts;
  const expected = createHmac("sha256", secretBytes(secret))
    .update(payload, "utf8")
    .digest("base64url");
  if (!safeEqual(signature, expected)) {
    throw new AnalysisReceiptError("invalid", "Chữ ký kết quả phân tích không hợp lệ.");
  }
  try {
    return claimsSchema.parse(
      JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    );
  } catch (error) {
    if (error instanceof AnalysisReceiptError) throw error;
    throw new AnalysisReceiptError("invalid", "Receipt không chứa claims hợp lệ.");
  }
}

export type CreateAnalysisReceiptInput = {
  userId: string;
  items: CommitItemPayload[];
  document?: unknown;
  secret: string;
  ttlSeconds?: number;
  now?: Date | number;
};

/**
 * Ký đúng payload mà server vừa extract + reconcile. Client chỉ được gửi lại
 * một tập con (bỏ chọn item); mọi sửa đổi nội dung, embedding, verdict hay
 * target đều làm hash lệch và bị từ chối ở commit.
 */
export function createAnalysisReceipt(input: CreateAnalysisReceiptInput): string {
  const items = commitItemsPayloadSchema.parse(input.items);
  const iat = nowSeconds(input.now);
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl <= 0 || ttl > 86_400) {
    throw new AnalysisReceiptError("invalid", "Thời hạn receipt không hợp lệ.");
  }
  return sign(
    claimsSchema.parse({
      v: TOKEN_VERSION,
      kind: "knowledge_analysis",
      sub: input.userId,
      item_hashes: items.map(itemHash),
      document_sha256: input.document === undefined ? null : sha256(input.document),
      iat,
      exp: iat + ttl,
      jti: randomUUID(),
    }),
    input.secret,
  );
}

export type VerifyAnalysisReceiptInput = {
  token: string;
  userId: string;
  items: CommitItemPayload[];
  document?: unknown;
  secret: string;
  now?: Date | number;
};

export function verifyAnalysisReceipt(
  input: VerifyAnalysisReceiptInput,
): AnalysisReceiptClaims {
  const claims = decodeAndVerify(input.token, input.secret);
  const now = nowSeconds(input.now);
  if (claims.exp <= now) {
    throw new AnalysisReceiptError("expired", "Kết quả phân tích đã hết hạn.");
  }
  if (claims.iat > now + 30 || claims.exp <= claims.iat) {
    throw new AnalysisReceiptError("invalid", "Thời gian receipt không hợp lệ.");
  }
  if (!safeEqual(claims.sub, input.userId)) {
    throw new AnalysisReceiptError("mismatch", "Người lưu không khớp người phân tích.");
  }

  const expectedDocument =
    input.document === undefined ? null : sha256(input.document);
  if (claims.document_sha256 !== expectedDocument) {
    throw new AnalysisReceiptError("mismatch", "Nguồn tài liệu đã bị thay đổi.");
  }

  const remaining = new Map<string, number>();
  for (const hash of claims.item_hashes) {
    remaining.set(hash, (remaining.get(hash) ?? 0) + 1);
  }
  const items = commitItemsPayloadSchema.parse(input.items);
  for (const item of items) {
    const hash = itemHash(item);
    const count = remaining.get(hash) ?? 0;
    if (count <= 0) {
      throw new AnalysisReceiptError(
        "mismatch",
        "Danh sách lưu không còn khớp kết quả AI đã phân tích.",
      );
    }
    remaining.set(hash, count - 1);
  }

  return claims;
}
