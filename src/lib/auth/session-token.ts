import { createHmac, timingSafeEqual } from "node:crypto";

const VERSION = "v1";
const DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60;
const USER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class SessionTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionTokenError";
  }
}

function secretBytes(secret: string): Buffer {
  const bytes = Buffer.from(secret, "utf8");
  if (bytes.byteLength < 32) {
    throw new SessionTokenError("Secret phiên đăng nhập phải có ít nhất 32 bytes.");
  }
  return bytes;
}

function nowSeconds(now?: Date | number): number {
  const milliseconds =
    now instanceof Date ? now.getTime() : typeof now === "number" ? now : Date.now();
  if (!Number.isFinite(milliseconds)) throw new SessionTokenError("Thời gian không hợp lệ.");
  return Math.floor(milliseconds / 1_000);
}

function signature(value: string, secret: string): string {
  return createHmac("sha256", secretBytes(secret))
    .update(`organization-memory-session:${value}`, "utf8")
    .digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createSessionToken(input: {
  userId: string;
  secret: string;
  ttlSeconds?: number;
  now?: Date | number;
}): string {
  if (!USER_ID_RE.test(input.userId)) throw new SessionTokenError("User ID không hợp lệ.");
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl <= 0 || ttl > 31 * 24 * 60 * 60) {
    throw new SessionTokenError("Thời hạn phiên không hợp lệ.");
  }
  const exp = nowSeconds(input.now) + ttl;
  const unsigned = `${VERSION}.${input.userId}.${exp}`;
  return `${unsigned}.${signature(unsigned, input.secret)}`;
}

export function verifySessionToken(input: {
  token: string;
  secret: string;
  now?: Date | number;
}): { userId: string; expiresAt: number } {
  if (!input.token || input.token.length > 1_024) {
    throw new SessionTokenError("Phiên không hợp lệ.");
  }
  const [version, userId, expRaw, actualSignature, ...extra] = input.token.split(".");
  const exp = Number(expRaw);
  if (
    version !== VERSION ||
    extra.length > 0 ||
    !USER_ID_RE.test(userId ?? "") ||
    !Number.isInteger(exp) ||
    exp <= 0 ||
    !actualSignature
  ) {
    throw new SessionTokenError("Phiên không đúng định dạng.");
  }
  const unsigned = `${version}.${userId}.${exp}`;
  if (!safeEqual(actualSignature, signature(unsigned, input.secret))) {
    throw new SessionTokenError("Chữ ký phiên không hợp lệ.");
  }
  if (exp <= nowSeconds(input.now)) throw new SessionTokenError("Phiên đã hết hạn.");
  return { userId, expiresAt: exp };
}
