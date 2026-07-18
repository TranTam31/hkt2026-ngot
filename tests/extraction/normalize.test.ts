import assert from "node:assert/strict";
import test from "node:test";
import { normalizeExtractedItem } from "../../src/lib/extraction/normalize";

const NOW = new Date("2026-07-18T10:00:00.000Z");

test("chuẩn hoá alias type và giữ citation có thật trong nguồn", () => {
  const rawText = "Lan sẽ gửi biên bản trước 17h hôm nay.";
  const item = normalizeExtractedItem(
    {
      type: "commitment",
      title: "Lan gửi biên bản",
      body: "Lan cam kết gửi biên bản trước 17h.",
      attributes: {},
      people: [
        {
          user_id: "u-lan",
          raw_name: "Lan",
          relation: "owner",
          resolved: true,
        },
      ],
      source_span: rawText,
    },
    rawText,
    { model: "test-model", extractedAt: NOW },
  );

  assert.equal(item.type, "action_item");
  assert.equal(item.source_span, rawText);
  assert.equal(item.attributes.needs_review, false);
  assert.equal(item.attributes.extraction_model, "test-model");
  assert.equal(item.attributes.extracted_at, NOW.toISOString());
});

test("không nhận citation do model diễn đạt lại là nguồn nguyên văn", () => {
  const rawText = "Team chốt dùng vendor A vì thời gian triển khai ngắn hơn.";
  const item = normalizeExtractedItem(
    {
      type: "decision",
      title: "Chọn vendor A",
      body: "Team đã chọn vendor A.",
      attributes: { reason: "Thời gian triển khai ngắn hơn" },
      people: [],
      source_span: "Team quyết định chọn vendor A vì triển khai nhanh.",
    },
    rawText,
    { model: "test-model", extractedAt: NOW },
  );

  assert.equal(
    item.source_span,
    "Team quyết định chọn vendor A vì triển khai nhanh.",
  );
  assert.equal(item.attributes.needs_review, true);
  assert.deepEqual(item.attributes.needs_review_reasons, ["source_span_not_exact"]);
});

test("field quyết định bị thiếu được đánh dấu nội bộ, không được bịa", () => {
  const rawText = "Đã chốt chuyển buổi họp sang thứ Sáu.";
  const item = normalizeExtractedItem(
    {
      type: "decision",
      title: "Chuyển lịch họp",
      body: "Buổi họp được chuyển sang thứ Sáu.",
      attributes: {},
      people: [],
      source_span: rawText,
    },
    rawText,
    { model: "test-model", extractedAt: NOW },
  );

  assert.equal(item.attributes.reason, undefined);
  assert.equal(item.attributes.needs_review, true);
  assert.deepEqual(item.attributes.needs_review_reasons, ["decision_missing_reason"]);
});

test("chuẩn hoá business time và loại mốc thời gian không đáng tin", () => {
  const rawText = "Quy trình có hiệu lực từ ngày 18/7/2026.";
  const item = normalizeExtractedItem(
    {
      type: "procedure",
      title: "Hiệu lực quy trình",
      body: "Quy trình có hiệu lực từ 18/7/2026.",
      attributes: {
        effective_from: "2026-07-18",
        effective_to: "không rõ",
      },
      people: [],
      source_span: rawText,
    },
    rawText,
    { model: "test-model", extractedAt: NOW },
  );

  assert.equal(item.attributes.effective_from, "2026-07-18T00:00:00.000Z");
  assert.equal(item.attributes.effective_to, undefined);
  assert.deepEqual(item.attributes.needs_review_reasons, ["effective_to_invalid"]);
});

test("model không thể tự gắn metadata nội bộ của workflow", () => {
  const rawText = "Đã chốt dùng vendor A.";
  const item = normalizeExtractedItem(
    {
      type: "decision",
      title: "Chọn vendor A",
      body: "Đã chọn vendor A.",
      attributes: {
        reason: "Theo nội dung nguồn",
        schema_version: "confirmed_work.v999",
        workflow_id: "forged-workflow",
        workflow_item_index: 0,
        needs_review: false,
      },
      people: [],
      source_span: rawText,
    },
    rawText,
    { model: "test-model", extractedAt: NOW },
  );

  assert.equal(item.attributes.schema_version, "decision.v1");
  assert.equal(item.attributes.workflow_id, undefined);
  assert.equal(item.attributes.workflow_item_index, undefined);
  assert.equal(item.attributes.extraction_model, "test-model");
});
