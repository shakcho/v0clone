-- Rollback: generation_source_ids_to_text
-- Warning: This may fail if there are composite keys stored that can't be converted to UUIDs

ALTER TABLE generations 
ALTER COLUMN data_source_ids TYPE UUID[] 
USING data_source_ids::UUID[];
