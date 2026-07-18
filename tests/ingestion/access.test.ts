import test from "node:test";
import assert from "node:assert/strict";
import {
  accessibleSourceDocumentCondition,
  canViewerAccessSourceDocument,
  SourceDocumentAccessError,
} from "../../src/lib/ingestion/access";

const viewerId = "11111111-1111-4111-8111-111111111111";

function document(
  overrides: Partial<Parameters<typeof canViewerAccessSourceDocument>[0]> = {},
) {
  return {
    visibility: "private",
    authoredBy: viewerId,
    lifecycleState: "active",
    processingState: "indexed",
    ...overrides,
  };
}

test("org source active is readable by an authenticated viewer", () => {
  assert.equal(
    canViewerAccessSourceDocument(
      document({ visibility: "org", authoredBy: null }),
      viewerId,
    ),
    true,
  );
});

test("private source is isolated to its owner", () => {
  assert.equal(canViewerAccessSourceDocument(document(), viewerId), true);
  assert.equal(
    canViewerAccessSourceDocument(
      document(),
      "22222222-2222-4222-8222-222222222222",
    ),
    false,
  );
});

test("archived, purged and failed sources fail closed", () => {
  assert.equal(
    canViewerAccessSourceDocument(document({ lifecycleState: "archived" }), viewerId),
    false,
  );
  assert.equal(
    canViewerAccessSourceDocument(document({ lifecycleState: "purged" }), viewerId),
    false,
  );
  assert.equal(
    canViewerAccessSourceDocument(document({ processingState: "failed" }), viewerId),
    false,
  );
});

test("unknown visibility and empty viewer fail closed", () => {
  assert.equal(
    canViewerAccessSourceDocument(document({ visibility: "team" }), viewerId),
    false,
  );
  assert.equal(canViewerAccessSourceDocument(document(), ""), false);
  assert.throws(
    () => accessibleSourceDocumentCondition(""),
    SourceDocumentAccessError,
  );
});
