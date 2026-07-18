-- Secure raw-context persistence.
--
-- Raw email/chat/meeting content is evidence, not canonical organizational truth.
-- Access is owned by source_documents and inherited by every version/chunk; child rows
-- deliberately do not carry an independently mutable visibility value.

ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "source_channel" text DEFAULT 'manual' NOT NULL;
--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "processing_state" text DEFAULT 'captured' NOT NULL;
--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "lifecycle_state" text DEFAULT 'active' NOT NULL;
--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "retention_until" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN IF NOT EXISTS "purged_at" timestamp with time zone;
--> statement-breakpoint

-- Exact-file idempotency uses the original bytes. Legacy versions keep NULL and
-- still fall back to content_hash in application code.
ALTER TABLE "source_document_versions" ADD COLUMN IF NOT EXISTS "original_sha256" text;
--> statement-breakpoint
DROP INDEX IF EXISTS "sdv_document_hash_uidx";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sdv_document_original_hash_uidx"
	ON "source_document_versions" USING btree ("document_id", "original_sha256")
	WHERE "original_sha256" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sdv_document_hash_idx"
	ON "source_document_versions" USING btree ("document_id", "content_hash");
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'sdv_original_hash_check'
	) THEN
		ALTER TABLE "source_document_versions"
			ADD CONSTRAINT "sdv_original_hash_check" CHECK (
				"original_sha256" IS NULL
				OR "original_sha256" ~ '^[0-9a-f]{64}$'
			);
	END IF;
END $$;
--> statement-breakpoint

-- Previous ingestion had no explicit publish action and forced every source to org.
-- Fail closed: owned legacy sources become private. Ownerless sources are retained for
-- audit but archived, so access-aware retrieval cannot surface them accidentally.
UPDATE "source_documents"
SET "visibility" = 'private'
WHERE "authored_by" IS NOT NULL;
--> statement-breakpoint
UPDATE "source_documents"
SET
	"visibility" = 'org',
	"lifecycle_state" = 'archived',
	"archived_at" = COALESCE("archived_at", now())
WHERE "authored_by" IS NULL;
--> statement-breakpoint
ALTER TABLE "source_documents" ALTER COLUMN "visibility" SET DEFAULT 'private';
--> statement-breakpoint

DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sd_visibility_check') THEN
		ALTER TABLE "source_documents"
			ADD CONSTRAINT "sd_visibility_check"
			CHECK ("visibility" IN ('private', 'org'));
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sd_private_owner_check') THEN
		ALTER TABLE "source_documents"
			ADD CONSTRAINT "sd_private_owner_check"
			CHECK ("visibility" <> 'private' OR "authored_by" IS NOT NULL);
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sd_processing_state_check') THEN
		ALTER TABLE "source_documents"
			ADD CONSTRAINT "sd_processing_state_check"
			CHECK ("processing_state" IN ('captured', 'indexing', 'indexed', 'failed'));
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sd_lifecycle_state_check') THEN
		ALTER TABLE "source_documents"
			ADD CONSTRAINT "sd_lifecycle_state_check"
			CHECK ("lifecycle_state" IN ('active', 'archived', 'purged'));
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sd_latest_version_check') THEN
		ALTER TABLE "source_documents"
			ADD CONSTRAINT "sd_latest_version_check" CHECK ("latest_version" >= 0);
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sd_source_channel_check') THEN
		ALTER TABLE "source_documents"
			ADD CONSTRAINT "sd_source_channel_check"
			CHECK (length(trim("source_channel")) > 0);
	END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "sd_access_idx"
	ON "source_documents" USING btree ("visibility", "authored_by", "lifecycle_state");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sd_channel_idx"
	ON "source_documents" USING btree ("source_channel");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sd_retention_idx"
	ON "source_documents" USING btree ("retention_until");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "source_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_version_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"text" text NOT NULL,
	"content_hash" text NOT NULL,
	"source_locator" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"embedding" vector(768),
	"raw_author" text,
	"author_user_id" uuid,
	"occurred_at" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"lifecycle_state" text DEFAULT 'captured' NOT NULL,
	"confidence" real,
	"expires_at" timestamp with time zone,
	"superseded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_chunks_document_version_id_source_document_versions_id_fk"
		FOREIGN KEY ("document_version_id") REFERENCES "public"."source_document_versions"("id")
		ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "source_chunks_author_user_id_users_id_fk"
		FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id")
		ON DELETE set null ON UPDATE no action,
	CONSTRAINT "source_chunks_superseded_by_source_chunks_id_fk"
		FOREIGN KEY ("superseded_by") REFERENCES "public"."source_chunks"("id")
		ON DELETE set null ON UPDATE no action,
	CONSTRAINT "sc_ordinal_check" CHECK ("ordinal" >= 1),
	CONSTRAINT "sc_text_check" CHECK (length(trim("text")) > 0),
	CONSTRAINT "sc_content_hash_check" CHECK ("content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "sc_lifecycle_state_check" CHECK (
		"lifecycle_state" IN (
			'captured', 'indexed', 'active_unverified', 'promoted',
			'dismissed', 'superseded', 'expired', 'archived'
		)
	),
	CONSTRAINT "sc_confidence_check" CHECK (
		"confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)
	),
	CONSTRAINT "sc_no_self_supersede_check" CHECK (
		"superseded_by" IS NULL OR "superseded_by" <> "id"
	)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sc_version_ordinal_uidx"
	ON "source_chunks" USING btree ("document_version_id", "ordinal");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sc_id_version_uidx"
	ON "source_chunks" USING btree ("id", "document_version_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sc_document_version_idx"
	ON "source_chunks" USING btree ("document_version_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sc_content_hash_idx"
	ON "source_chunks" USING btree ("content_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sc_lifecycle_expiry_idx"
	ON "source_chunks" USING btree ("lifecycle_state", "expires_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sc_author_user_idx"
	ON "source_chunks" USING btree ("author_user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sc_occurred_idx"
	ON "source_chunks" USING btree ("occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sc_superseded_by_idx"
	ON "source_chunks" USING btree ("superseded_by");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sc_embedding_idx"
	ON "source_chunks" USING hnsw ("embedding" vector_cosine_ops);
--> statement-breakpoint

-- A source version is immutable evidence. Retention may DELETE it (cascading to chunks),
-- but content changes must create a new numbered version.
CREATE OR REPLACE FUNCTION "reject_source_document_version_update"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	RAISE EXCEPTION 'source_document_versions are immutable; create a new version instead';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "source_document_versions_immutable" ON "source_document_versions";
--> statement-breakpoint
CREATE TRIGGER "source_document_versions_immutable"
	BEFORE UPDATE ON "source_document_versions"
	FOR EACH ROW EXECUTE FUNCTION "reject_source_document_version_update"();
--> statement-breakpoint

-- Chunk evidence is immutable after capture. The embedding may be assigned once after the
-- row is created; changing an existing vector requires a new chunk/version. Lifecycle,
-- confidence and entity-resolution metadata remain intentionally mutable.
CREATE OR REPLACE FUNCTION "protect_source_chunk_evidence"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF NEW."document_version_id" IS DISTINCT FROM OLD."document_version_id"
		OR NEW."ordinal" IS DISTINCT FROM OLD."ordinal"
		OR NEW."text" IS DISTINCT FROM OLD."text"
		OR NEW."content_hash" IS DISTINCT FROM OLD."content_hash"
		OR NEW."source_locator" IS DISTINCT FROM OLD."source_locator"
		OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
	THEN
		RAISE EXCEPTION 'source chunk evidence is immutable; create a new chunk/version instead';
	END IF;

	IF OLD."embedding" IS NOT NULL
		AND NEW."embedding"::text IS DISTINCT FROM OLD."embedding"::text
	THEN
		RAISE EXCEPTION 'source chunk embedding is immutable after first assignment';
	END IF;

	RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "source_chunks_evidence_immutable" ON "source_chunks";
--> statement-breakpoint
CREATE TRIGGER "source_chunks_evidence_immutable"
	BEFORE UPDATE ON "source_chunks"
	FOR EACH ROW EXECUTE FUNCTION "protect_source_chunk_evidence"();
--> statement-breakpoint

ALTER TABLE "document_version_items" ADD COLUMN IF NOT EXISTS "source_chunk_id" uuid;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dvi_source_chunk_idx"
	ON "document_version_items" USING btree ("source_chunk_id");
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dvi_chunk_same_version_fk') THEN
		ALTER TABLE "document_version_items"
			ADD CONSTRAINT "dvi_chunk_same_version_fk"
			FOREIGN KEY ("source_chunk_id", "document_version_id")
			REFERENCES "public"."source_chunks"("id", "document_version_id")
			ON DELETE NO ACTION ON UPDATE NO ACTION;
	END IF;
END $$;
--> statement-breakpoint

COMMENT ON TABLE "source_chunks" IS
	'Unverified raw context. Access is inherited from source_documents; this table is not canonical organizational knowledge.';
--> statement-breakpoint
COMMENT ON COLUMN "source_chunks"."lifecycle_state" IS
	'Only active_unverified is eligible for the raw-context retrieval lane; promotion must create/link a knowledge_item.';
--> statement-breakpoint

-- Defense in depth for Supabase/PostgREST. Raw source access is server-mediated in this
-- application, so direct public/anon/authenticated SQL API access is intentionally denied.
-- The DATABASE_URL role must be the table owner or carry BYPASSRLS (Supabase service role).
-- RLS does not replace viewer scoping in application queries: owner/service roles bypass it.
ALTER TABLE "source_documents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "source_document_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "source_chunks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "document_version_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "raw_context_server_only" ON "source_documents";
--> statement-breakpoint
CREATE POLICY "raw_context_server_only" ON "source_documents"
	AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
--> statement-breakpoint
DROP POLICY IF EXISTS "raw_context_server_only" ON "source_document_versions";
--> statement-breakpoint
CREATE POLICY "raw_context_server_only" ON "source_document_versions"
	AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
--> statement-breakpoint
DROP POLICY IF EXISTS "raw_context_server_only" ON "source_chunks";
--> statement-breakpoint
CREATE POLICY "raw_context_server_only" ON "source_chunks"
	AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
--> statement-breakpoint
DROP POLICY IF EXISTS "raw_context_server_only" ON "document_version_items";
--> statement-breakpoint
CREATE POLICY "raw_context_server_only" ON "document_version_items"
	AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
