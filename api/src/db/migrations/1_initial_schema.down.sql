-- Rollback: initial_schema
-- Description: Remove initial database schema

-- Drop triggers first
DROP TRIGGER IF EXISTS update_deployments_updated_at ON deployments;
DROP TRIGGER IF EXISTS update_data_sources_updated_at ON data_sources;
DROP TRIGGER IF EXISTS update_projects_updated_at ON projects;

-- Drop trigger function
DROP FUNCTION IF EXISTS update_updated_at_column();

-- Drop indexes
DROP INDEX IF EXISTS idx_deployments_generation_id;
DROP INDEX IF EXISTS idx_deployments_project_id;
DROP INDEX IF EXISTS idx_generations_project_version;
DROP INDEX IF EXISTS idx_generations_project_id;
DROP INDEX IF EXISTS idx_data_sources_project_id;

-- Drop tables in reverse order of creation (due to foreign keys)
DROP TABLE IF EXISTS deployments;
DROP TABLE IF EXISTS generations;
DROP TABLE IF EXISTS data_sources;
DROP TABLE IF EXISTS projects;

-- Note: We don't drop the uuid-ossp extension as it might be used by other schemas

