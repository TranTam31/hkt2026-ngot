import assert from "node:assert/strict";
import test from "node:test";
import {
  assertRetrievalViewerId,
  canAccessRecord,
  canExposeLinkedMetadata,
} from "../../src/lib/rag/access";

const org = { visibility: "org", authoredBy: "user-a" };
const privateA = { visibility: "private", authoredBy: "user-a" };
const privateB = { visibility: "private", authoredBy: "user-b" };

test("org được chia sẻ, private chỉ chủ sở hữu đọc được", () => {
  assert.equal(canAccessRecord(org, null), true);
  assert.equal(canAccessRecord(org, "user-b"), true);
  assert.equal(canAccessRecord(privateA, "user-a"), true);
  assert.equal(canAccessRecord(privateA, "user-b"), false);
  assert.equal(canAccessRecord(privateA, null), false);
});

test("visibility lạ bị default-deny", () => {
  assert.equal(
    canAccessRecord({ visibility: "team", authoredBy: "user-a" }, "user-a"),
    false,
  );
});

test("linked metadata chỉ hiện khi cả hai đầu mút đều accessible", () => {
  assert.equal(canExposeLinkedMetadata(org, privateA, "user-a"), true);
  assert.equal(canExposeLinkedMetadata(org, privateA, "user-b"), false);
  assert.equal(canExposeLinkedMetadata(privateA, privateB, "user-a"), false);
});

test("viewerId undefined hoặc chuỗi rỗng bị từ chối thay vì âm thầm mở scope", () => {
  assert.throws(() => assertRetrievalViewerId(undefined));
  assert.throws(() => assertRetrievalViewerId("   "));
  assert.doesNotThrow(() => assertRetrievalViewerId(null));
});
