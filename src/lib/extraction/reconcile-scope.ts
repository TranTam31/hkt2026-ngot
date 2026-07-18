import type { RetrievedChunk } from "@/lib/rag/retrieve";
import type { ExtractedItem } from "./schema";

export const RELATED_MAX_DISTANCE = 0.55;
export const RETRIEVAL_CANDIDATES = 12;

const CONTEXT_KEYS = [
  "subject_key",
  "project",
  "event",
  "process",
  "workflow",
  "customer",
  "vendor",
  "entity",
] as const;

const GENERIC_SCOPE_WORDS = new Set([
  "du",
  "an",
  "project",
  "chuong",
  "trinh",
  "program",
  "quy",
  "process",
  "su",
  "kien",
  "event",
]);

function normalizedScopeTokens(value: unknown): string[] {
  if (typeof value !== "string" && typeof value !== "number") return [];
  const normalized = String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normalized) return [];
  const meaningful = normalized
    .split(/\s+/)
    .filter((token) => token.length > 1 && !GENERIC_SCOPE_WORDS.has(token));
  return meaningful.length > 0 ? [...new Set(meaningful)] : normalized.split(/\s+/);
}

function sameScopeValue(left: unknown, right: unknown, strict: boolean): boolean {
  const a = normalizedScopeTokens(left);
  const b = normalizedScopeTokens(right);
  if (a.length === 0 || b.length === 0) return true;
  if (strict) return a.join(" ") === b.join(" ");
  const rightSet = new Set(b);
  const overlap = a.filter((token) => rightSet.has(token)).length;
  return overlap / Math.min(a.length, b.length) >= 0.6;
}

export function scopeConflict(
  candidateAttributes: Record<string, unknown>,
  existingAttributes: Record<string, unknown>,
): boolean {
  for (const key of CONTEXT_KEYS) {
    const candidateValue = candidateAttributes[key];
    const existingValue = existingAttributes[key];
    if (candidateValue === undefined || existingValue === undefined) continue;
    if (!sameScopeValue(candidateValue, existingValue, key === "subject_key")) {
      return true;
    }
  }
  return false;
}

function scopeMatchScore(
  candidateAttributes: Record<string, unknown>,
  existingAttributes: Record<string, unknown>,
): number {
  let score = 0;
  for (const key of CONTEXT_KEYS) {
    if (
      candidateAttributes[key] !== undefined &&
      existingAttributes[key] !== undefined &&
      sameScopeValue(candidateAttributes[key], existingAttributes[key], key === "subject_key")
    ) {
      score += key === "subject_key" ? 4 : 1;
    }
  }
  return score;
}

export function selectRelatedForCandidate(
  candidate: ExtractedItem,
  chunks: RetrievedChunk[],
  limit = 4,
  maxDistance = RELATED_MAX_DISTANCE,
): RetrievedChunk[] {
  return chunks
    .filter((chunk) => chunk.distance <= maxDistance)
    .filter((chunk) => !scopeConflict(candidate.attributes, chunk.attributes))
    .sort((left, right) => {
      const scopeDelta =
        scopeMatchScore(candidate.attributes, right.attributes) -
        scopeMatchScore(candidate.attributes, left.attributes);
      return scopeDelta || left.distance - right.distance;
    })
    .slice(0, limit);
}
