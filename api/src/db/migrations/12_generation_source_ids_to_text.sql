-- Migration: generation_source_ids_to_text
-- Created at: 2024-01-08
-- Description: Change data_source_ids in generations from UUID[] to TEXT[] to support composite selection keys

-- Change the column type from UUID[] to TEXT[]
-- This allows storing both simple UUIDs and composite keys like "uuid:automationId"
ALTER TABLE generations 
ALTER COLUMN data_source_ids TYPE TEXT[] 
USING data_source_ids::TEXT[];
