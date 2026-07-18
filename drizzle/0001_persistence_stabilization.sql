-- Additive persistence migration for immutable knowledge revisions and document provenance.
-- Existing knowledge rows are retained; supersedes links are used to reconstruct revision chains.

ALTER TABLE "knowledge_item" ADD COLUMN IF NOT EXISTS "version_set_id" uuid;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ADD COLUMN IF NOT EXISTS "revision" integer;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ADD COLUMN IF NOT EXISTS "is_current" boolean;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ADD COLUMN IF NOT EXISTS "valid_to" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ADD COLUMN IF NOT EXISTS "content_hash" text;
--> statement-breakpoint

-- Fold the previously script-managed auth/entity-resolution columns into the
-- additive migration so a fresh deployment matches the checked-in schema.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_username_unique" ON "users" ("username");
--> statement-breakpoint
ALTER TABLE "item_people" ADD COLUMN IF NOT EXISTS "ambiguous" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "item_people" ADD COLUMN IF NOT EXISTS "candidate_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "item_people" ADD COLUMN IF NOT EXISTS "external" boolean DEFAULT false NOT NULL;
--> statement-breakpoint

-- Start every legacy row as a singleton. The recursive update below then folds rows connected
-- by `supersedes` into one deterministic version_set_id rooted at the oldest reachable item.
UPDATE "knowledge_item"
SET
	"version_set_id" = COALESCE("version_set_id", "id"),
	"revision" = COALESCE("revision", 1),
	"is_current" = COALESCE(
		"is_current",
		lower(COALESCE("attributes"->>'superseded', 'false')) <> 'true'
	);
--> statement-breakpoint

-- Keep the partial unique-current index satisfiable if these columns/index were previously
-- created with db:push. The transaction computes lineage first, then elects current heads.
UPDATE "knowledge_item" SET "is_current" = false;
--> statement-breakpoint

WITH RECURSIVE "ancestry"("item_id", "ancestor_id", "path", "depth") AS (
	SELECT "id", "id", ARRAY["id"]::uuid[], 0
	FROM "knowledge_item"
	UNION ALL
	SELECT
		"ancestry"."item_id",
		"item_links"."to_id",
		"ancestry"."path" || "item_links"."to_id",
		"ancestry"."depth" + 1
	FROM "ancestry"
	JOIN "item_links"
		ON "item_links"."from_id" = "ancestry"."ancestor_id"
		AND "item_links"."relation" = 'supersedes'
	WHERE NOT ("item_links"."to_id" = ANY("ancestry"."path"))
		AND (
			SELECT count(*)
			FROM "item_links" AS "siblings"
			WHERE "siblings"."to_id" = "item_links"."to_id"
				AND "siblings"."relation" = 'supersedes'
		) = 1
),
"roots" AS (
	SELECT DISTINCT ON ("item_id")
		"item_id",
		"ancestor_id" AS "root_id"
	FROM "ancestry"
	ORDER BY "item_id", "depth" DESC, "ancestor_id"
)
UPDATE "knowledge_item" AS "item"
SET "version_set_id" = "roots"."root_id"
FROM "roots"
WHERE "item"."id" = "roots"."item_id";
--> statement-breakpoint

-- A fork (multiple successors replacing one target) is not a trustworthy linear revision
-- chain. Keep every successor as its own current lineage and retire only the shared target.
WITH "ambiguous_targets" AS (
	SELECT
		"links"."to_id" AS "target_id",
		min("successor"."created_at") AS "first_change_at"
	FROM "item_links" AS "links"
	JOIN "knowledge_item" AS "successor" ON "successor"."id" = "links"."from_id"
	WHERE "links"."relation" = 'supersedes'
	GROUP BY "links"."to_id"
	HAVING count(*) > 1
)
UPDATE "knowledge_item" AS "target"
SET
	"is_current" = false,
	"valid_to" = COALESCE("target"."valid_to", "ambiguous_targets"."first_change_at"),
	"attributes" = ("target"."attributes" - 'superseded_by') || jsonb_build_object(
		'superseded', true
	)
FROM "ambiguous_targets"
WHERE "target"."id" = "ambiguous_targets"."target_id";
--> statement-breakpoint

-- Revisions are ordered by recorded time with the UUID as a deterministic tie-breaker.
-- A legacy singleton explicitly marked superseded remains historical even if its successor
-- link is missing, avoiding accidental resurrection during backfill.
WITH "ordered" AS (
	SELECT
		"id",
		row_number() OVER (
			PARTITION BY "version_set_id"
			ORDER BY "created_at" ASC, "id" ASC
		)::integer AS "revision_number",
		row_number() OVER (
			PARTITION BY "version_set_id"
			ORDER BY "created_at" DESC, "id" DESC
		)::integer AS "reverse_revision_number",
		lead("id") OVER (
			PARTITION BY "version_set_id"
			ORDER BY "created_at" ASC, "id" ASC
		) AS "next_id",
		lead("created_at") OVER (
			PARTITION BY "version_set_id"
			ORDER BY "created_at" ASC, "id" ASC
		) AS "next_created_at"
	FROM "knowledge_item"
)
UPDATE "knowledge_item" AS "item"
SET
	"revision" = "ordered"."revision_number",
	"is_current" = (
		"ordered"."reverse_revision_number" = 1
		AND lower(COALESCE("item"."attributes"->>'superseded', 'false')) <> 'true'
	),
	"valid_to" = CASE
		WHEN "ordered"."reverse_revision_number" = 1
			AND lower(COALESCE("item"."attributes"->>'superseded', 'false')) <> 'true'
			THEN NULL
		ELSE COALESCE("ordered"."next_created_at", "item"."valid_to")
	END,
	"attributes" = CASE
		WHEN "ordered"."reverse_revision_number" = 1
			AND lower(COALESCE("item"."attributes"->>'superseded', 'false')) <> 'true'
			THEN "item"."attributes" - 'superseded' - 'superseded_by'
		WHEN "ordered"."next_id" IS NOT NULL
			THEN "item"."attributes" || jsonb_build_object(
				'superseded', true,
				'superseded_by', "ordered"."next_id"::text
			)
		ELSE "item"."attributes"
	END
FROM "ordered"
WHERE "item"."id" = "ordered"."id";
--> statement-breakpoint

-- Stable canonical hash for existing rows. This is deliberately a backfill only; callers may
-- provide a stronger hash for future rows without being overwritten by a database trigger.
UPDATE "knowledge_item"
SET "content_hash" = md5(
	jsonb_build_array(
		"type",
		"title",
		"body",
		"attributes",
		"source_text",
		"source_link",
		"authored_by"::text,
		"team_id"::text,
		"visibility"
	)::text
)
WHERE "content_hash" IS NULL;
--> statement-breakpoint

ALTER TABLE "knowledge_item" ALTER COLUMN "version_set_id" SET DEFAULT gen_random_uuid();
--> statement-breakpoint
ALTER TABLE "knowledge_item" ALTER COLUMN "version_set_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ALTER COLUMN "revision" SET DEFAULT 1;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ALTER COLUMN "revision" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ALTER COLUMN "is_current" SET DEFAULT true;
--> statement-breakpoint
ALTER TABLE "knowledge_item" ALTER COLUMN "is_current" SET NOT NULL;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "ki_version_set_idx"
	ON "knowledge_item" USING btree ("version_set_id", "revision");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ki_current_idx"
	ON "knowledge_item" USING btree ("is_current");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ki_content_hash_idx"
	ON "knowledge_item" USING btree ("content_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ki_attributes_gin_idx"
	ON "knowledge_item" USING gin ("attributes");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ki_search_fts_idx"
	ON "knowledge_item" USING gin ((
		setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
		setweight(to_tsvector('simple', coalesce("body", '')), 'B') ||
		setweight(to_tsvector('simple', coalesce("source_text", '')), 'C')
	));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ki_current_version_set_uidx"
	ON "knowledge_item" USING btree ("version_set_id")
	WHERE "is_current" = true;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ki_version_set_revision_uidx"
	ON "knowledge_item" USING btree ("version_set_id", "revision");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ki_workflow_item_uidx"
	ON "knowledge_item" USING btree (
		("attributes"->>'workflow_id'),
		("attributes"->>'workflow_item_index')
	)
	WHERE "attributes" ? 'workflow_id'
		AND "attributes" ? 'workflow_item_index';
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'ki_revision_positive_check'
	) THEN
		ALTER TABLE "knowledge_item"
			ADD CONSTRAINT "ki_revision_positive_check" CHECK ("revision" >= 1);
	END IF;
END $$;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "il_to_idx" ON "item_links" USING btree ("to_id");
--> statement-breakpoint

-- Do not silently discard duplicate edges. Abort before adding the unique index so an operator
-- can inspect the redundant rows while the transaction leaves all existing data untouched.
DO $$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM "item_links"
		GROUP BY "from_id", "to_id", "relation"
		HAVING count(*) > 1
	) THEN
		RAISE EXCEPTION 'Cannot add il_edge_uidx: duplicate item_links edges exist';
	END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "il_edge_uidx"
	ON "item_links" USING btree ("from_id", "to_id", "relation");
--> statement-breakpoint

-- NOT VALID preserves any legacy self-links while enforcing the rule for all new writes.
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'il_no_self_check'
	) THEN
		ALTER TABLE "item_links"
			ADD CONSTRAINT "il_no_self_check" CHECK ("from_id" <> "to_id") NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "item_links" WHERE "from_id" = "to_id") THEN
		ALTER TABLE "item_links" VALIDATE CONSTRAINT "il_no_self_check";
	ELSE
		RAISE NOTICE 'il_no_self_check remains NOT VALID because legacy self-links exist';
	END IF;
END $$;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "source_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"mime_type" text NOT NULL,
	"authored_by" uuid,
	"team_id" uuid,
	"visibility" text DEFAULT 'org' NOT NULL,
	"latest_version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_documents_authored_by_users_id_fk"
		FOREIGN KEY ("authored_by") REFERENCES "public"."users"("id")
		ON DELETE no action ON UPDATE no action,
	CONSTRAINT "source_documents_team_id_teams_id_fk"
		FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id")
		ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sd_team_idx" ON "source_documents" USING btree ("team_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sd_updated_idx" ON "source_documents" USING btree ("updated_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "source_document_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content_hash" text NOT NULL,
	"original_filename" text,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"extracted_text" text NOT NULL,
	"extraction_method" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_document_versions_document_id_source_documents_id_fk"
		FOREIGN KEY ("document_id") REFERENCES "public"."source_documents"("id")
		ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "source_document_versions_created_by_users_id_fk"
		FOREIGN KEY ("created_by") REFERENCES "public"."users"("id")
		ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sdv_document_version_uidx"
	ON "source_document_versions" USING btree ("document_id", "version");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sdv_document_hash_uidx"
	ON "source_document_versions" USING btree ("document_id", "content_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sdv_document_idx"
	ON "source_document_versions" USING btree ("document_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "document_version_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_version_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"relation" text NOT NULL,
	"source_excerpt" text NOT NULL,
	"source_locator" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "document_version_items_document_version_id_source_document_versions_id_fk"
		FOREIGN KEY ("document_version_id") REFERENCES "public"."source_document_versions"("id")
		ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "document_version_items_item_id_knowledge_item_id_fk"
		FOREIGN KEY ("item_id") REFERENCES "public"."knowledge_item"("id")
		ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "dvi_version_item_uidx"
	ON "document_version_items" USING btree ("document_version_id", "item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dvi_item_idx"
	ON "document_version_items" USING btree ("item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dvi_version_idx"
	ON "document_version_items" USING btree ("document_version_id");
