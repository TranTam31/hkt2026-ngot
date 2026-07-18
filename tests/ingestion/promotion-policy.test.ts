import assert from "node:assert/strict";
import test from "node:test";
import {
  assertExplicitPublication,
  publicCandidateSourceText,
  stripPrivateProvenance,
} from "../../src/lib/ingestion/promotion-policy";

test("khong cho cong bo candidate neu thieu xac nhan ro rang", () => {
  assert.throws(() => assertExplicitPublication(1, false), /xác nhận rõ/);
  assert.doesNotThrow(() => assertExplicitPublication(0, false));
  assert.doesNotThrow(() => assertExplicitPublication(2, true));
});

test("citation org chỉ dùng đúng excerpt nguồn đã chọn", () => {
  assert.equal(
    publicCandidateSourceText({ source_span: "  Team chốt dùng A.  " }),
    "Team chốt dùng A.",
  );
  assert.throws(
    () => publicCandidateSourceText({ source_span: "  " }),
    /trích dẫn nguồn nguyên văn/,
  );
});

test("loai provenance rieng truoc khi dua vao knowledge org", () => {
  assert.deepEqual(
    stripPrivateProvenance({
      severity: "high",
      source_name: "Email bí mật",
      source_locator: { page: 1 },
      source_document_id: "private-id",
      raw_sender: "secret@example.org",
      private_source_thread: "thread-1",
    }),
    { severity: "high" },
  );
});
