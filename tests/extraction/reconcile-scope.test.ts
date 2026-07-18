import assert from "node:assert/strict";
import test from "node:test";
import {
  scopeConflict,
  selectRelatedForCandidate,
} from "../../src/lib/extraction/reconcile-scope";
import type { ExtractedItem } from "../../src/lib/extraction/schema";
import type { RetrievedChunk } from "../../src/lib/rag/retrieve";

function candidate(attributes: Record<string, unknown>): ExtractedItem {
  return {
    type: "decision",
    title: "Chọn vendor A",
    body: "Đã chọn vendor A.",
    attributes,
    people: [],
    source_span: "Chốt chọn vendor A.",
  };
}

function chunk(
  id: string,
  distance: number,
  attributes: Record<string, unknown>,
): RetrievedChunk {
  return {
    id,
    type: "decision",
    title: "Quyết định cũ",
    body: "body",
    sourceText: "source",
    sourceLink: null,
    attributes,
    createdAt: "2026-07-01T00:00:00.000Z",
    authorName: null,
    authorActive: null,
    teamName: null,
    versionSetId: id,
    revision: 1,
    isCurrent: true,
    validTo: null,
    documentId: null,
    documentVersionId: null,
    sourceName: null,
    sourceVersion: null,
    sourceLocator: {},
    people: [],
    relations: [],
    distance,
    lexicalScore: 0,
    retrievalScore: 0,
  };
}

test("subject_key khác nhau là xung đột scope tuyệt đối", () => {
  assert.equal(
    scopeConflict({ subject_key: "event-2026" }, { subject_key: "event-2025" }),
    true,
  );
});

test("tên project cùng nghĩa sau chuẩn hoá vẫn được coi cùng scope", () => {
  assert.equal(
    scopeConflict(
      { project: "Dự án AIV Workshop 2026" },
      { project: "Project AIV Workshop 2026" },
    ),
    false,
  );
});

test("lọc item gần nhưng khác project và ưu tiên scope khớp", () => {
  const selected = selectRelatedForCandidate(
    candidate({ project: "Project Alpha" }),
    [
      chunk("different", 0.1, { project: "Project Beta" }),
      chunk("unknown", 0.2, {}),
      chunk("same", 0.3, { project: "Dự án Alpha" }),
    ],
  );
  assert.deepEqual(
    selected.map((item) => item.id),
    ["same", "unknown"],
  );
});

test("candidate từ phiên bản trước có thể được ép vào review dù vector xa", () => {
  const previousVersion = chunk("previous", 0.91, {
    subject_key: "vendor-livestream",
  });
  const current = candidate({ subject_key: "vendor-livestream" });

  assert.deepEqual(selectRelatedForCandidate(current, [previousVersion]), []);
  assert.deepEqual(
    selectRelatedForCandidate(
      current,
      [previousVersion],
      4,
      Number.POSITIVE_INFINITY,
    ).map((item) => item.id),
    ["previous"],
  );
});
