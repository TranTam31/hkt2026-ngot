import assert from "node:assert/strict";
import test from "node:test";
import {
  CONTEXT_CHUNK_MAX_CHARS,
  buildContextChunkDrafts,
  inferSourceChannel,
} from "../../src/lib/ingestion/context-chunks";

test("nguồn ngắn tạo một chunk có hash và locator bất biến", () => {
  const source = "[Trang 1]\nEmail xác nhận lịch họp.\n\nBob sẽ chuẩn bị agenda.";
  const chunks = buildContextChunkDrafts(source);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].ordinal, 1);
  assert.equal(chunks[0].text, source);
  assert.match(chunks[0].contentHash, /^[a-f0-9]{64}$/);
  assert.equal(chunks[0].locator.page, 1);
  assert.equal(chunks[0].locator.start_char, 0);
  assert.equal(chunks[0].locator.end_char, source.length);
});

test("nguồn dài được chia bounded chunks không rỗng và ordinal liên tục", () => {
  const paragraphs = Array.from(
    { length: 40 },
    (_, index) => `Đoạn ${index + 1}: ${"nội dung nghiệp vụ ".repeat(20)}`,
  );
  const chunks = buildContextChunkDrafts(paragraphs.join("\n\n"));
  assert.ok(chunks.length > 1);
  chunks.forEach((chunk, index) => {
    assert.equal(chunk.ordinal, index + 1);
    assert.ok(chunk.text.length > 0);
    assert.ok(chunk.text.length <= CONTEXT_CHUNK_MAX_CHARS);
  });
});

test("source channel được suy ra không cần thêm thao tác người dùng", () => {
  assert.equal(
    inferSourceChannel({
      name: "Trao đổi vendor",
      extractedText: "From: alice@example.org\nTo: bob@example.org\nSubject: Banner",
    }),
    "email",
  );
  assert.equal(
    inferSourceChannel({ name: "Slack launch", extractedText: "Alice: đã nhận" }),
    "chat",
  );
  assert.equal(
    inferSourceChannel({ name: "Biên bản họp tuần", extractedText: "Nội dung" }),
    "meeting",
  );
  assert.equal(
    inferSourceChannel({ name: "SOP", extractedText: "Quy trình vận hành" }),
    "manual",
  );
});
