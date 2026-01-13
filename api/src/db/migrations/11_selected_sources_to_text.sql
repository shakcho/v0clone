-- Migration: selected_sources_to_text
-- Created at: 2024-01-08
-- Description: Change selected_data_sources from UUID[] to TEXT[] to support composite selection keys
-- Composite keys format: "dataSourceId:automationId" for Kognitos automations

-- Drop the existing index
DROP INDEX IF EXISTS idx_projects_selected_sources;

-- Change the column type from UUID[] to TEXT[]
-- This allows storing both simple UUIDs and composite keys like "uuid:automationId"
ALTER TABLE projects 
ALTER COLUMN selected_data_sources TYPE TEXT[] 
USING selected_data_sources::TEXT[];

-- Recreate the index for the new column type
CREATE INDEX IF NOT EXISTS idx_projects_selected_sources ON projects USING GIN (selected_data_sources);
