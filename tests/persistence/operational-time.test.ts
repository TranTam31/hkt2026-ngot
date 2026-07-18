import assert from "node:assert/strict";
import test from "node:test";
import {
  operationalIso,
  operationalTimestamp,
} from "../../src/lib/surface/operational-time";

test("occurred_at has priority over effective_at and created_at", () => {
  const attributes = {
    occurred_at: "2026-07-15T08:00:00.000Z",
    effective_at: "2026-07-16T08:00:00.000Z",
  };

  assert.equal(
    operationalIso(attributes, "2026-07-17T08:00:00.000Z"),
    "2026-07-15T08:00:00.000Z",
  );
});

test("effective_at is used when occurred_at is invalid", () => {
  assert.equal(
    operationalIso(
      { occurred_at: "không rõ", effective_at: "2026-07-16T08:00:00.000Z" },
      "2026-07-17T08:00:00.000Z",
    ),
    "2026-07-16T08:00:00.000Z",
  );
});

test("created_at is the safe fallback", () => {
  const createdAt = "2026-07-17T08:00:00.000Z";
  assert.equal(operationalTimestamp({}, createdAt), new Date(createdAt).getTime());
});

test("effective_from được dùng cho taxonomy mới", () => {
  assert.equal(
    operationalIso(
      { effective_from: "2026-07-14T08:00:00.000Z" },
      "2026-07-17T08:00:00.000Z",
    ),
    "2026-07-14T08:00:00.000Z",
  );
});
