-- Distinguish the immutable uploaded artifact from normalized parser/OCR text.
-- Legacy versions remain nullable because the original bytes are no longer available.

ALTER TABLE "source_document_versions"
	ADD COLUMN IF NOT EXISTS "original_sha256" text;
--> statement-breakpoint

DROP INDEX IF EXISTS "sdv_document_hash_uidx";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sdv_document_hash_idx"
	ON "source_document_versions" USING btree ("document_id", "content_hash");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sdv_document_original_hash_uidx"
	ON "source_document_versions" USING btree ("document_id", "original_sha256")
	WHERE "original_sha256" IS NOT NULL;
--> statement-breakpoint

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'sdv_original_hash_check'
	) THEN
		ALTER TABLE "source_document_versions"
			ADD CONSTRAINT "sdv_original_hash_check"
			CHECK (
				"original_sha256" IS NULL
				OR "original_sha256" ~ '^[0-9a-f]{64}$'
			);
	END IF;
END $$;
