export const DEFAULT_RAW_CONTEXT_RETENTION_DAYS = 180;
export const MAX_RAW_CONTEXT_RETENTION_DAYS = 3_650;

export function rawContextRetentionDays(
  value = process.env.RAW_CONTEXT_RETENTION_DAYS,
): number {
  if (!value?.trim()) return DEFAULT_RAW_CONTEXT_RETENTION_DAYS;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_RAW_CONTEXT_RETENTION_DAYS) {
    throw new Error(
      `RAW_CONTEXT_RETENTION_DAYS phải là số nguyên từ 1 đến ${MAX_RAW_CONTEXT_RETENTION_DAYS}.`,
    );
  }
  return parsed;
}

export function rawContextRetentionUntil(
  now = new Date(),
  days = rawContextRetentionDays(),
): Date {
  const value = new Date(now);
  value.setUTCDate(value.getUTCDate() + days);
  return value;
}

export function isRawContextActive(
  input: {
    lifecycleState: string;
    expiresAt?: Date | string | null;
  },
  now = new Date(),
): boolean {
  if (input.lifecycleState !== "active_unverified") return false;
  if (!input.expiresAt) return false;
  const expiresAt =
    input.expiresAt instanceof Date ? input.expiresAt : new Date(input.expiresAt);
  return Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() > now.getTime();
}
