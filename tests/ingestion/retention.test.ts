import assert from "node:assert/strict";
import test from "node:test";
import {
  isRawContextActive,
  rawContextRetentionDays,
  rawContextRetentionUntil,
} from "../../src/lib/ingestion/retention";

test("retention mặc định và mốc hết hạn deterministic", () => {
  assert.equal(rawContextRetentionDays(undefined), 180);
  assert.equal(
    rawContextRetentionUntil(new Date("2026-01-01T00:00:00Z"), 30).toISOString(),
    "2026-01-31T00:00:00.000Z",
  );
});

test("retention config lạ bị fail closed", () => {
  assert.throws(() => rawContextRetentionDays("0"));
  assert.throws(() => rawContextRetentionDays("abc"));
  assert.throws(() => rawContextRetentionDays("99999"));
});

test("chỉ active_unverified chưa hết hạn được dùng làm context", () => {
  const now = new Date("2026-07-18T00:00:00Z");
  assert.equal(
    isRawContextActive(
      { lifecycleState: "active_unverified", expiresAt: "2026-07-19T00:00:00Z" },
      now,
    ),
    true,
  );
  assert.equal(
    isRawContextActive(
      { lifecycleState: "active_unverified", expiresAt: "2026-07-17T00:00:00Z" },
      now,
    ),
    false,
  );
  assert.equal(
    isRawContextActive({ lifecycleState: "active_unverified", expiresAt: null }, now),
    false,
  );
  assert.equal(isRawContextActive({ lifecycleState: "promoted" }, now), false);
});
