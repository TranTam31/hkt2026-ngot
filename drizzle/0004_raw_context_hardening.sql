-- Fail-closed data repair before adding stricter raw-context constraints.

-- Every active raw source gets a finite retention window. Existing explicit
-- shorter windows are preserved.
UPDATE "source_documents"
SET "retention_until" = now() + interval '180 days'
WHERE "lifecycle_state" = 'active'
  AND "retention_until" IS NULL;
--> statement-breakpoint

-- Chunks inherit the parent retention deadline. An active row without a vector
-- is not retrievable; return it to captured so the reindex job can retry.
UPDATE "source_chunks"
SET "lifecycle_state" = 'captured', "updated_at" = now()
WHERE "lifecycle_state" = 'active_unverified'
  AND "embedding" IS NULL;
--> statement-breakpoint
UPDATE "source_documents" AS "document"
SET "processing_state" = 'captured', "updated_at" = now()
WHERE "document"."lifecycle_state" = 'active'
  AND EXISTS (
    SELECT 1
    FROM "source_document_versions" AS "version"
    JOIN "source_chunks" AS "chunk"
      ON "chunk"."document_version_id" = "version"."id"
    WHERE "version"."document_id" = "document"."id"
      AND "chunk"."lifecycle_state" = 'captured'
      AND "chunk"."embedding" IS NULL
  );
--> statement-breakpoint
UPDATE "source_chunks" AS "chunk"
SET "expires_at" = COALESCE(
  "chunk"."expires_at",
  "document"."retention_until",
  now() + interval '180 days'
)
FROM "source_document_versions" AS "version"
JOIN "source_documents" AS "document"
  ON "document"."id" = "version"."document_id"
WHERE "chunk"."document_version_id" = "version"."id"
  AND "chunk"."expires_at" IS NULL;
--> statement-breakpoint

-- Legacy document ingestion had no explicit publication boundary. Any org
-- knowledge linked to a now-private raw source is quarantined, not deleted:
-- provenance stays auditable to its owner, while Ask/Plan RAG cannot retrieve
-- the item until a future explicit re-publication creates a reviewed revision.
WITH "private_source_items" AS (
  SELECT
    "link"."item_id",
    CASE
      WHEN count(DISTINCT "document"."authored_by") = 1
        THEN min("document"."authored_by"::text)::uuid
      ELSE NULL
    END AS "fallback_owner"
  FROM "document_version_items" AS "link"
  JOIN "source_document_versions" AS "version"
    ON "version"."id" = "link"."document_version_id"
  JOIN "source_documents" AS "document"
    ON "document"."id" = "version"."document_id"
  WHERE "document"."visibility" = 'private'
  GROUP BY "link"."item_id"
)
UPDATE "knowledge_item" AS "item"
SET
  "visibility" = 'private',
  "authored_by" = COALESCE("item"."authored_by", "source"."fallback_owner"),
  "source_link" = NULL,
  "embedding" = NULL,
  "content_hash" = NULL,
  "attributes" = (
    SELECT COALESCE(jsonb_object_agg("entry"."key", "entry"."value"), '{}'::jsonb)
    FROM jsonb_each("item"."attributes") AS "entry"
    WHERE "entry"."key" NOT IN (
      'source_name',
      'source_kind',
      'source_locator',
      'source_excerpt',
      'source_document_id',
      'source_document_version_id',
      'source_document_version',
      'source_link',
      'original_filename',
      'message_id',
      'thread_id'
    )
      AND "entry"."key" !~ '^(raw_|private_source_)'
  ) || jsonb_build_object(
    'publication_state', 'quarantined_unverified',
    'quarantined_at', now(),
    'quarantine_reason', 'legacy_private_source_without_explicit_promotion'
  )
FROM "private_source_items" AS "source"
WHERE "item"."id" = "source"."item_id"
  AND "item"."visibility" = 'org'
  -- Không quarantine một fact/decision canonical chỉ vì một private document
  -- về sau trích dẫn lại nó bằng relation=carried_forward.
  AND "item"."attributes" ? 'source_document_id'
  AND COALESCE("item"."attributes"->>'publication_state', '') <> 'published_explicit';
