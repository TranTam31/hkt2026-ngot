import assert from "node:assert/strict";
import test from "node:test";
import {
  applyTruthStatusDisclosure,
  NOT_FOUND,
  validateStructuredAnswer,
} from "../../src/lib/rag/grounding";

test("validateStructuredAnswer chấp nhận citation khớp schema và text", () => {
  const result = validateStructuredAnswer(
    {
      answer: "Vendor hiện tại là Bình Minh. [Nguồn 2]",
      sufficient_evidence: true,
      cited_source_numbers: [2, 2],
      citations: [
        { source_number: 2, quote: "Chốt dùng vendor Bình Minh" },
      ],
    },
    [
      { sourceText: "Nguồn khác." },
      { sourceText: "Team: Chốt dùng vendor Bình Minh cho sự kiện." },
      { sourceText: "Nguồn thứ ba." },
    ],
  );

  assert.equal(result.found, true);
  assert.deepEqual(result.citedNumbers, [2]);
});

test("validateStructuredAnswer fail closed khi citation sai hoặc không xuất hiện", () => {
  const outOfRange = validateStructuredAnswer(
    {
      answer: "Có bằng chứng. [Nguồn 9]",
      sufficient_evidence: true,
      cited_source_numbers: [9],
      citations: [{ source_number: 9, quote: "một câu có thật" }],
    },
    [{ sourceText: "nguồn một" }, { sourceText: "nguồn hai" }],
  );
  const missingLabel = validateStructuredAnswer(
    {
      answer: "Có bằng chứng nhưng thiếu nhãn.",
      sufficient_evidence: true,
      cited_source_numbers: [1],
      citations: [{ source_number: 1, quote: "đây là bằng chứng" }],
    },
    [
      { sourceText: "đây là bằng chứng trong nguồn" },
      { sourceText: "nguồn hai" },
    ],
  );

  assert.deepEqual(outOfRange, {
    found: false,
    answer: NOT_FOUND,
    citedNumbers: [],
  });
  assert.equal(missingLabel.found, false);
});

test("validateStructuredAnswer từ chối quote không tồn tại trong nguồn", () => {
  const result = validateStructuredAnswer(
    {
      answer: "Vendor hiện tại là Bình Minh. [Nguồn 1]",
      sufficient_evidence: true,
      cited_source_numbers: [1],
      citations: [
        { source_number: 1, quote: "Model tự viết một câu không có thật" },
      ],
    },
    [{ sourceText: "Team chốt dùng vendor Sao Mai." }],
  );
  assert.equal(result.found, false);
});

test("applyTruthStatusDisclosure bảo đảm nhãn synthetic, hybrid và raw source", () => {
  const answer = applyTruthStatusDisclosure("Nội dung trả lời. [Nguồn 1]", [
    { attributes: { truth_status: "synthetic" } },
    { attributes: { truth_status: "hybrid" } },
    { attributes: { truth_status: "unverified_source" } },
  ]);

  assert.match(answer, /kịch bản demo/i);
  assert.match(answer, /tài liệu tham chiếu/i);
  assert.match(answer, /trích trực tiếp từ tài liệu nguồn/i);
});
