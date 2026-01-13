-- Rollback: selected_sources_to_text
-- Warning: This may fail if there are composite keys stored that can't be converted to UUIDs

DROP INDEX IF EXISTS idx_projects_selected_sources;

-- Note: This rollback will fail if any values contain composite keys (e.g., "uuid:automationId")
-- Only run this if all selected_data_sources entries are valid UUIDs
ALTER TABLE projects 
ALTER COLUMN selected_data_sources TYPE UUID[] 
USING selected_data_sources::UUID[];

CREATE INDEX IF NOT EXISTS idx_projects_selected_sources ON projects USING GIN (selected_data_sources);
