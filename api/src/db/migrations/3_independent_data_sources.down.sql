-- Rollback: independent_data_sources

-- Drop the junction table
DROP TABLE IF EXISTS project_data_sources;

-- Drop the global index
DROP INDEX IF EXISTS idx_data_sources_global;

-- Remove description column
ALTER TABLE data_sources DROP COLUMN IF EXISTS description;

-- Restore the original foreign key with CASCADE
ALTER TABLE data_sources 
  DROP CONSTRAINT IF EXISTS data_sources_project_id_fkey;

ALTER TABLE data_sources 
  ADD CONSTRAINT data_sources_project_id_fkey 
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;

-- NOTE: Cannot restore NOT NULL if there are existing NULL values
-- You may need to clean up data manually before running this rollback

