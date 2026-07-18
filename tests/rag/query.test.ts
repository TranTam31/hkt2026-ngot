import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLexicalTsQuery,
  inferRetrievalMode,
} from "../../src/lib/rag/query";

test("inferRetrievalMode chỉ mở lịch sử khi câu hỏi có ý định thời gian", () => {
  assert.equal(inferRetrievalMode("Vendor hiện tại là ai?"), "current");
  assert.equal(
    inferRetrievalMode("Vì sao đổi từ vendor cũ sang vendor mới?"),
    "history",
  );
});

test("buildLexicalTsQuery giữ từ nội dung, bỏ stop-word và khử trùng", () => {
  assert.equal(
    buildLexicalTsQuery("Vì sao đổi vendor vendor An Phú?"),
    "đổi | vendor | phú",
  );
  assert.equal(buildLexicalTsQuery("là gì và có được không"), null);
});
