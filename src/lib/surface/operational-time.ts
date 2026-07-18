const OPERATIONAL_TIME_KEYS = [
  "occurred_at",
  "effective_at",
  "effective_from",
] as const;

function parsedTimestamp(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "string" && !value.trim()) return null;

  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

/**
 * Business time wins over ingestion time. Invalid/missing metadata degrades safely to
 * knowledge_item.created_at so old rows remain usable after the additive migration.
 */
export function operationalTimestamp(
  attributes: Record<string, unknown> | null | undefined,
  createdAt: string | Date,
): number {
  for (const key of OPERATIONAL_TIME_KEYS) {
    const timestamp = parsedTimestamp(attributes?.[key]);
    if (timestamp !== null) return timestamp;
  }

  return parsedTimestamp(createdAt instanceof Date ? createdAt.toISOString() : createdAt) ?? 0;
}

export function operationalIso(
  attributes: Record<string, unknown> | null | undefined,
  createdAt: string | Date,
): string {
  const timestamp = operationalTimestamp(attributes, createdAt);
  return timestamp > 0 ? new Date(timestamp).toISOString() : String(createdAt);
}
