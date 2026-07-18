import assert from "node:assert/strict";
import test from "node:test";
import {
  AnalysisReceiptError,
  createAnalysisReceipt,
  verifyAnalysisReceipt,
} from "../../src/lib/extraction/analysis-receipt";
import type { CommitItemPayload } from "../../src/lib/extraction/commit-schema";

const SECRET = "test-secret-that-is-longer-than-thirty-two-bytes";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOW = new Date("2026-07-18T10:00:00.000Z");

function makeItem(title: string): CommitItemPayload {
  return {
    item: {
      type: "decision",
      title,
      body: `${title} body`,
      attributes: { reason: "Có căn cứ" },
      people: [],
      source_span: `${title} source`,
    },
    embedding: Array.from({ length: 768 }, (_, index) => index / 1_000),
    verdict: "new",
    targetId: null,
  };
}

test("cho phép commit một tập con nguyên vẹn của kết quả analyze", () => {
  const items = [makeItem("A"), makeItem("B")];
  const token = createAnalysisReceipt({
    userId: USER_ID,
    items,
    secret: SECRET,
    now: NOW,
  });

  const claims = verifyAnalysisReceipt({
    token,
    userId: USER_ID,
    items: [items[1]],
    secret: SECRET,
    now: NOW,
  });
  assert.equal(claims.item_hashes.length, 2);
});

test("từ chối item bị sửa sau analyze", () => {
  const original = makeItem("A");
  const token = createAnalysisReceipt({
    userId: USER_ID,
    items: [original],
    secret: SECRET,
    now: NOW,
  });
  const tampered = structuredClone(original);
  tampered.item.body = "Nội dung do client tự thay đổi";

  assert.throws(
    () =>
      verifyAnalysisReceipt({
        token,
        userId: USER_ID,
        items: [tampered],
        secret: SECRET,
        now: NOW,
      }),
    (error) => error instanceof AnalysisReceiptError && error.code === "mismatch",
  );
});

test("ràng buộc receipt với user và tài liệu nguồn", () => {
  const item = makeItem("A");
  const document = {
    name: "SOP",
    contentHash: "abc",
    chunks: [
      {
        ordinal: 1,
        text: "Nội dung nguồn đã chia đoạn",
        embedding: Array.from({ length: 768 }, (_, index) => index / 10_000),
      },
    ],
  };
  const token = createAnalysisReceipt({
    userId: USER_ID,
    items: [item],
    document,
    secret: SECRET,
    now: NOW,
  });

  assert.throws(
    () =>
      verifyAnalysisReceipt({
        token,
        userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        items: [item],
        document,
        secret: SECRET,
        now: NOW,
      }),
    AnalysisReceiptError,
  );
  assert.throws(
    () =>
      verifyAnalysisReceipt({
        token,
        userId: USER_ID,
        items: [item],
        document: { ...document, name: "SOP giả" },
        secret: SECRET,
        now: NOW,
      }),
    AnalysisReceiptError,
  );
  assert.throws(
    () =>
      verifyAnalysisReceipt({
        token,
        userId: USER_ID,
        items: [item],
        document: {
          ...document,
          chunks: [{ ...document.chunks[0], text: "Chunk đã bị client sửa" }],
        },
        secret: SECRET,
        now: NOW,
      }),
    AnalysisReceiptError,
  );
});

test("từ chối receipt hết hạn", () => {
  const item = makeItem("A");
  const token = createAnalysisReceipt({
    userId: USER_ID,
    items: [item],
    secret: SECRET,
    ttlSeconds: 60,
    now: NOW,
  });
  assert.throws(
    () =>
      verifyAnalysisReceipt({
        token,
        userId: USER_ID,
        items: [item],
        secret: SECRET,
        now: NOW.getTime() + 61_000,
      }),
    (error) => error instanceof AnalysisReceiptError && error.code === "expired",
  );
});
