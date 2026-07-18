import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import {
  PlanReviewSchema,
  ResolutionSchema,
  type PlanReview,
  type Resolution,
} from "./contracts";
import { evaluateConfirmationGate } from "./gate";

const TOKEN_VERSION = 1 as const;
const HEADER = { alg: "HS256", typ: "JWT" } as const;
const SHA256_RE = /^[a-f0-9]{64}$/;

export const MIN_TOKEN_SECRET_BYTES = 32;
export const DEFAULT_REVIEW_TOKEN_TTL_SECONDS = 20 * 60;
export const DEFAULT_CONFIRMATION_TOKEN_TTL_SECONDS = 10 * 60;

export type TokenSecret = string | Uint8Array;

export type WorkIntentTokenErrorCode =
  | "invalid"
  | "expired"
  | "mismatch"
  | "not_ready";

export class WorkIntentTokenError extends Error {
  readonly code: WorkIntentTokenErrorCode;

  constructor(code: WorkIntentTokenErrorCode, message: string) {
    super(message);
    this.name = "WorkIntentTokenError";
    this.code = code;
  }
}

const baseClaims = {
  v: z.literal(TOKEN_VERSION),
  sub: z.string().min(1),
  proposal_sha256: z.string().regex(SHA256_RE),
  review_sha256: z.string().regex(SHA256_RE),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
  jti: z.string().min(1),
};

export const ReviewTokenClaimsSchema = z
  .object({
    ...baseClaims,
    kind: z.literal("work_intent_review"),
    review: PlanReviewSchema,
  })
  .strict();

export const ConfirmationTokenClaimsSchema = z
  .object({
    ...baseClaims,
    kind: z.literal("work_intent_confirmation"),
    review: PlanReviewSchema,
    resolutions: z.array(ResolutionSchema),
    resolutions_sha256: z.string().regex(SHA256_RE),
    review_token_sha256: z.string().regex(SHA256_RE),
  })
  .strict();

export type ReviewTokenClaims = z.infer<typeof ReviewTokenClaimsSchema>;
export type ConfirmationTokenClaims = z.infer<
  typeof ConfirmationTokenClaimsSchema
>;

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
    if (!Number.isFinite(value)) throw new Error("Không thể hash số không hữu hạn.");
    return value;
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === "object") {
    const out: Record<string, JsonValue> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const child = (value as Record<string, unknown>)[key];
      if (child !== undefined) out[key] = canonicalize(child);
    }
    return out;
  }
  throw new Error(`Không thể canonicalize kiểu ${typeof value}.`);
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function sha256Text(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function hashProposal(proposalText: string): string {
  return sha256Text(proposalText);
}

export function hashReview(reviewInput: PlanReview | unknown): string {
  const review = PlanReviewSchema.parse(reviewInput);
  return sha256Text(stableStringify(review));
}

function normalizedResolutions(resolutionsInput: Resolution[] | unknown): Resolution[] {
  const resolutions = z.array(ResolutionSchema).parse(resolutionsInput);
  return [...resolutions]
    .map((resolution) => ({ ...resolution, note: resolution.note.trim() }))
    .sort((a, b) => a.finding_id.localeCompare(b.finding_id));
}

export function hashResolutions(resolutionsInput: Resolution[] | unknown): string {
  return sha256Text(stableStringify(normalizedResolutions(resolutionsInput)));
}

function secretBytes(secret: TokenSecret): Uint8Array {
  const bytes = typeof secret === "string" ? Buffer.from(secret, "utf8") : secret;
  if (bytes.byteLength < MIN_TOKEN_SECRET_BYTES) {
    throw new WorkIntentTokenError(
      "invalid",
      `Secret ký token phải có ít nhất ${MIN_TOKEN_SECRET_BYTES} bytes.`,
    );
  }
  return bytes;
}

function nowSeconds(now?: Date | number): number {
  const milliseconds =
    now instanceof Date ? now.getTime() : typeof now === "number" ? now : Date.now();
  if (!Number.isFinite(milliseconds)) {
    throw new WorkIntentTokenError("invalid", "Mốc thời gian token không hợp lệ.");
  }
  return Math.floor(milliseconds / 1_000);
}

function expiry(iat: number, ttlSeconds: number): number {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0 || ttlSeconds > 86_400) {
    throw new WorkIntentTokenError(
      "invalid",
      "Thời hạn token phải là số giây nguyên trong khoảng 1..86400.",
    );
  }
  return iat + ttlSeconds;
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodeJson(encoded: string): unknown {
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw new WorkIntentTokenError("invalid", "Token không chứa JSON hợp lệ.");
  }
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function signClaims(claims: ReviewTokenClaims | ConfirmationTokenClaims, secret: TokenSecret) {
  const header = encode(HEADER);
  const payload = encode(claims);
  const input = `${header}.${payload}`;
  const signature = createHmac("sha256", secretBytes(secret))
    .update(input, "utf8")
    .digest("base64url");
  return `${input}.${signature}`;
}

function verifySignature(token: string, secret: TokenSecret): unknown {
  if (token.length > 262_144) {
    throw new WorkIntentTokenError("invalid", "Token vượt quá kích thước cho phép.");
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) {
    throw new WorkIntentTokenError("invalid", "Token không đúng định dạng.");
  }
  const [headerPart, payloadPart, signature] = parts;
  const header = decodeJson(headerPart);
  if (
    !header ||
    typeof header !== "object" ||
    (header as Record<string, unknown>).alg !== HEADER.alg ||
    (header as Record<string, unknown>).typ !== HEADER.typ
  ) {
    throw new WorkIntentTokenError("invalid", "Thuật toán token không hợp lệ.");
  }
  const expected = createHmac("sha256", secretBytes(secret))
    .update(`${headerPart}.${payloadPart}`, "utf8")
    .digest("base64url");
  if (!safeEqual(signature, expected)) {
    throw new WorkIntentTokenError("invalid", "Chữ ký token không hợp lệ.");
  }
  return decodeJson(payloadPart);
}

function validateTime(
  claims: { iat: number; exp: number },
  now?: Date | number,
) {
  const current = nowSeconds(now);
  if (claims.exp <= current) {
    throw new WorkIntentTokenError("expired", "Token đã hết hạn.");
  }
  if (claims.iat > current + 30 || claims.exp <= claims.iat) {
    throw new WorkIntentTokenError("invalid", "Thời gian trong token không hợp lệ.");
  }
}

function expectHash(actual: string, expected: string, label: string) {
  if (!safeEqual(actual, expected)) {
    throw new WorkIntentTokenError("mismatch", `${label} không khớp token.`);
  }
}

export type CreateReviewTokenInput = {
  userId: string;
  proposalText: string;
  review: PlanReview;
  secret: TokenSecret;
  ttlSeconds?: number;
  now?: Date | number;
};

export function createReviewToken(input: CreateReviewTokenInput): string {
  const review = PlanReviewSchema.parse(input.review);
  const proposalHash = hashProposal(input.proposalText);
  expectHash(review.proposal_sha256, proposalHash, "Proposal trong review");
  const iat = nowSeconds(input.now);
  return signClaims(
    ReviewTokenClaimsSchema.parse({
      v: TOKEN_VERSION,
      kind: "work_intent_review",
      sub: input.userId,
      proposal_sha256: proposalHash,
      review_sha256: hashReview(review),
      review,
      iat,
      exp: expiry(iat, input.ttlSeconds ?? DEFAULT_REVIEW_TOKEN_TTL_SECONDS),
      jti: randomUUID(),
    }),
    input.secret,
  );
}

export type VerifyReviewTokenInput = {
  token: string;
  userId: string;
  proposalText: string;
  secret: TokenSecret;
  now?: Date | number;
  /** @deprecated Review đã nằm trong token; field này chỉ để tương thích caller cũ. */
  review?: PlanReview;
};

export function verifyReviewToken(input: VerifyReviewTokenInput): ReviewTokenClaims {
  const claims = ReviewTokenClaimsSchema.parse(
    verifySignature(input.token, input.secret),
  );
  validateTime(claims, input.now);
  if (!safeEqual(claims.sub, input.userId)) {
    throw new WorkIntentTokenError("mismatch", "User không khớp token review.");
  }
  expectHash(claims.proposal_sha256, hashProposal(input.proposalText), "Proposal");
  expectHash(claims.review.proposal_sha256, claims.proposal_sha256, "Proposal trong review");
  expectHash(claims.review_sha256, hashReview(claims.review), "Review");
  if (input.review) {
    expectHash(claims.review_sha256, hashReview(input.review), "Review caller gửi kèm");
  }
  return claims;
}

type CreateConfirmationTokenBase = {
  userId: string;
  proposalText: string;
  resolutions: Resolution[];
  secret: TokenSecret;
  ttlSeconds?: number;
  now?: Date | number;
};

export type CreateConfirmationTokenInput = CreateConfirmationTokenBase &
  (
    | { reviewToken: string; token?: never; review?: never }
    | {
        /** @deprecated Dùng reviewToken; review không còn cần vì token tự chứa. */
        token: string;
        reviewToken?: never;
        review?: PlanReview;
      }
  );

export function createConfirmationToken(
  input: CreateConfirmationTokenInput,
): string {
  const reviewToken = input.reviewToken ?? input.token;
  if (!reviewToken) {
    throw new WorkIntentTokenError("invalid", "Thiếu review token.");
  }
  const reviewClaims = verifyReviewToken({
    token: reviewToken,
    userId: input.userId,
    proposalText: input.proposalText,
    secret: input.secret,
    now: input.now,
  });
  const review = reviewClaims.review;
  if (input.review) {
    expectHash(reviewClaims.review_sha256, hashReview(input.review), "Review caller gửi kèm");
  }
  const resolutions = normalizedResolutions(input.resolutions);
  const gate = evaluateConfirmationGate(review, resolutions);
  if (!gate.ready) {
    throw new WorkIntentTokenError(
      "not_ready",
      `Chưa thể xác nhận kế hoạch: ${gate.missing.map((item) => item.message).join(" ")}`,
    );
  }

  const iat = nowSeconds(input.now);
  const requestedExpiry = expiry(
    iat,
    input.ttlSeconds ?? DEFAULT_CONFIRMATION_TOKEN_TTL_SECONDS,
  );
  const exp = Math.min(requestedExpiry, reviewClaims.exp);
  if (exp <= iat) {
    throw new WorkIntentTokenError("expired", "Token review không còn đủ hạn sử dụng.");
  }

  return signClaims(
    ConfirmationTokenClaimsSchema.parse({
      v: TOKEN_VERSION,
      kind: "work_intent_confirmation",
      sub: input.userId,
      proposal_sha256: reviewClaims.proposal_sha256,
      review_sha256: reviewClaims.review_sha256,
      review,
      resolutions,
      resolutions_sha256: hashResolutions(resolutions),
      review_token_sha256: sha256Text(reviewToken),
      iat,
      exp,
      jti: randomUUID(),
    }),
    input.secret,
  );
}

export type VerifyConfirmationTokenInput = {
  confirmationToken: string;
  userId: string;
  proposalText: string;
  secret: TokenSecret;
  now?: Date | number;
  /** @deprecated Confirmation token đã tự chứa các field này. */
  reviewToken?: string;
  /** @deprecated Confirmation token đã tự chứa các field này. */
  review?: PlanReview;
  /** @deprecated Confirmation token đã tự chứa các field này. */
  resolutions?: Resolution[];
};

export function verifyConfirmationToken(
  input: VerifyConfirmationTokenInput,
): ConfirmationTokenClaims {
  const claims = ConfirmationTokenClaimsSchema.parse(
    verifySignature(input.confirmationToken, input.secret),
  );
  validateTime(claims, input.now);
  if (!safeEqual(claims.sub, input.userId)) {
    throw new WorkIntentTokenError(
      "mismatch",
      "User không khớp token xác nhận.",
    );
  }
  expectHash(claims.proposal_sha256, hashProposal(input.proposalText), "Proposal");
  expectHash(claims.review.proposal_sha256, claims.proposal_sha256, "Proposal trong review");
  expectHash(claims.review_sha256, hashReview(claims.review), "Review");
  expectHash(
    claims.resolutions_sha256,
    hashResolutions(claims.resolutions),
    "Danh sách xử lý",
  );
  if (input.review) {
    expectHash(claims.review_sha256, hashReview(input.review), "Review caller gửi kèm");
  }
  if (input.resolutions) {
    expectHash(
      claims.resolutions_sha256,
      hashResolutions(input.resolutions),
      "Danh sách xử lý caller gửi kèm",
    );
  }
  if (input.reviewToken) {
    expectHash(
      claims.review_token_sha256,
      sha256Text(input.reviewToken),
      "Review token caller gửi kèm",
    );
  }

  const gate = evaluateConfirmationGate(claims.review, claims.resolutions);
  if (!gate.ready) {
    throw new WorkIntentTokenError("not_ready", "Các vấn đề chưa được xử lý đủ.");
  }
  return claims;
}
