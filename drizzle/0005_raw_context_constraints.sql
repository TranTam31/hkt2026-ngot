DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sc_active_retrieval_check') THEN
		ALTER TABLE "source_chunks"
			ADD CONSTRAINT "sc_active_retrieval_check" CHECK (
				"lifecycle_state" <> 'active_unverified'
				OR ("embedding" IS NOT NULL AND "expires_at" IS NOT NULL)
			);
	END IF;
END $$;
--> statement-breakpoint
-- NOT VALID preserves immutable legacy evidence that may predate these rules,
-- while PostgreSQL still enforces every new insert/update after this migration.
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sdv_content_hash_check') THEN
		ALTER TABLE "source_document_versions"
			ADD CONSTRAINT "sdv_content_hash_check"
			CHECK ("content_hash" ~ '^[0-9a-f]{64}$') NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sdv_version_positive_check') THEN
		ALTER TABLE "source_document_versions"
			ADD CONSTRAINT "sdv_version_positive_check" CHECK ("version" >= 1) NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sdv_byte_size_check') THEN
		ALTER TABLE "source_document_versions"
			ADD CONSTRAINT "sdv_byte_size_check" CHECK ("byte_size" >= 0) NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sdv_extracted_text_check') THEN
		ALTER TABLE "source_document_versions"
			ADD CONSTRAINT "sdv_extracted_text_check"
			CHECK (length(trim("extracted_text")) > 0) NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sd_active_retention_check') THEN
		ALTER TABLE "source_documents"
			ADD CONSTRAINT "sd_active_retention_check"
			CHECK ("lifecycle_state" <> 'active' OR "retention_until" IS NOT NULL);
	END IF;
END $$;
