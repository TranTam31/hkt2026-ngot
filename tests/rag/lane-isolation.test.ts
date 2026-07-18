import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("generic Ask không được query raw source chunks", () => {
  const source = readFileSync(
    new URL("../../src/lib/rag/retrieve.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /source_chunks|active_unverified|raw_context/);
});

test("generic Ask không mở một raw-source lane riêng", () => {
  const source = readFileSync(
    new URL("../../src/lib/rag/answer.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /retrieveSourceContext|retrieve-source-context/);
  assert.doesNotMatch(source, /retrievalMode === "source"/);
});

test("Plan Review có raw context lane và trust marker riêng", () => {
  const source = readFileSync(
    new URL("../../src/lib/work-intent/retrieve-context.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /from source_chunks sc/);
  assert.match(source, /active_unverified/);
  assert.match(source, /origin === "knowledge" \? "verified" : "unverified"/);
  assert.match(source, /sd\.authored_by::text = \$\{options\.viewerId\}/);
});
