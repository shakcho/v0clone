-- Rollback: project_selected_sources
DROP INDEX IF EXISTS idx_projects_selected_sources;
ALTER TABLE projects DROP COLUMN IF EXISTS selected_data_sources;

