-- Rollback: generation_metadata
-- Remove metadata column from generations table

DROP INDEX IF EXISTS idx_generations_metadata;
ALTER TABLE generations DROP COLUMN IF EXISTS metadata;

