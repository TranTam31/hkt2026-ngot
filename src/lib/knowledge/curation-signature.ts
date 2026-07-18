import { createHmac, timingSafeEqual } from "node:crypto";
import type { CurationSourceInput } from "./curation-schema";
import type { CommitItem } from "@/lib/extraction/pipeline";

const APPROVAL_TTL_MS = 30 * 60 * 1_000;

type CandidateForSigning = Pick<
  CommitItem,
  "item" | "embedding" | "verdict" | "targetId"
>;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }

  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`)
    .join(",")}}`;
}

function signingSecret(): string {
  const secret =
    process.env.CURATION_SIGNING_SECRET?.trim() ||
    process.env.GEMINI_API_KEY?.trim();
  if (!secret) {
    throw new Error(
      "CURATION_SIGNING_SECRET hoặc GEMINI_API_KEY chưa được cấu hình.",
    );
  }
  return secret;
}

function signature(
  expiresAt: number,
  source: CurationSourceInput,
  candidate: CandidateForSigning,
): string {
  const payload = stableStringify({ source, candidate });
  return createHmac("sha256", signingSecret())
    .update(`orgmemory-curation-v1.${expiresAt}.${payload}`)
    .digest("base64url");
}

/** Ký đúng candidate + nguồn đã được server analyze; token hết hạn sau 30 phút. */
export function signCurationCandidate(
  source: CurationSourceInput,
  candidate: CandidateForSigning,
): string {
  const expiresAt = Date.now() + APPROVAL_TTL_MS;
  return `${expiresAt}.${signature(expiresAt, source, candidate)}`;
}

export function verifyCurationCandidate(
  token: string,
  source: CurationSourceInput,
  candidate: CandidateForSigning,
): boolean {
  const [rawExpiresAt, provided] = token.split(".");
  const expiresAt = Number(rawExpiresAt);
  if (!provided || !Number.isSafeInteger(expiresAt) || expiresAt < Date.now()) {
    return false;
  }

  const expected = signature(expiresAt, source, candidate);
  const actualBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}
