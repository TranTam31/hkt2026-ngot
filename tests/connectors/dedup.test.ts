import assert from "node:assert/strict";
import test from "node:test";
import { dedupBatch, contentHash, normalizeForHash } from "../../src/lib/connectors/dedup";
import type { RawEvent } from "../../src/lib/connectors/contracts";

function ev(over: Partial<RawEvent> = {}): RawEvent {
  return {
    sourceType: "gmail",
    externalId: over.externalId ?? "id-1",
    threadId: over.threadId ?? "t1",
    authorHandle: over.authorHandle ?? "minh@gmail.com",
    authorDisplay: over.authorDisplay ?? "Minh",
    recipients: over.recipients ?? [],
    contextLabel: over.contextLabel ?? "sub",
    timestamp: over.timestamp ?? new Date("2026-01-01T10:00:00Z"),
    text: over.text ?? "Chốt vendor An Phú nhé",
    ...over,
  };
}

// (a) Trùng do sync lại → cùng externalId.
test("khử trùng theo externalId trong cùng mẻ", () => {
  const out = dedupBatch([ev({ externalId: "x" }), ev({ externalId: "x" })]);
  assert.equal(out.length, 1);
});

// (b) Trùng do chat 1-1 → externalId khác nhưng nội dung y hệt.
test("khử trùng 1-1 theo contentHash dù externalId khác", () => {
  const out = dedupBatch([
    ev({ externalId: "a" }),
    ev({ externalId: "b" }), // bản copy phía người kia
  ]);
  assert.equal(out.length, 1);
});

// (c) Trùng do group chat → nhiều bản copy cùng nội dung.
test("khử trùng group: 3 bản copy còn 1", () => {
  const out = dedupBatch([
    ev({ externalId: "g1" }),
    ev({ externalId: "g2" }),
    ev({ externalId: "g3" }),
  ]);
  assert.equal(out.length, 1);
});

test("giữ lại các event khác nội dung", () => {
  const out = dedupBatch([
    ev({ externalId: "a", text: "Chốt vendor An Phú" }),
    ev({ externalId: "b", text: "Ngân sách 80 triệu" }),
  ]);
  assert.equal(out.length, 2);
});

test("contentHash bỏ qua khoảng trắng thừa / hoa thường", () => {
  const h1 = contentHash(ev({ text: "Chốt   vendor   An Phú" }));
  const h2 = contentHash(ev({ text: "chốt vendor an phú" }));
  assert.equal(h1, h2);
});

test("normalizeForHash gộp khoảng trắng và hạ thường", () => {
  assert.equal(normalizeForHash("  Hello   WORLD \n\n x "), "hello world\nx");
});

test("mỗi event ra đều có contentHash gán sẵn", () => {
  const out = dedupBatch([ev({ externalId: "z" })]);
  assert.equal(typeof out[0].contentHash, "string");
  assert.equal(out[0].contentHash.length, 64); // sha256 hex
});
