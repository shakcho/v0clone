-- Migration: independent_data_sources
-- Created at: 2025-01-02T00:00:00.000Z
-- Description: Make data sources independent of projects (project_id becomes optional)

-- Step 1: Drop the foreign key constraint and NOT NULL constraint
ALTER TABLE data_sources 
  ALTER COLUMN project_id DROP NOT NULL;

-- Step 2: Drop the CASCADE on delete and add a SET NULL behavior
ALTER TABLE data_sources 
  DROP CONSTRAINT IF EXISTS data_sources_project_id_fkey;

ALTER TABLE data_sources 
  ADD CONSTRAINT data_sources_project_id_fkey 
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;

-- Step 3: Add a description field for data sources
ALTER TABLE data_sources 
  ADD COLUMN IF NOT EXISTS description TEXT;

-- Step 4: Add index for querying global data sources
CREATE INDEX IF NOT EXISTS idx_data_sources_global ON data_sources(id) WHERE project_id IS NULL;

-- Step 5: Create a junction table for project <-> data source relationships
-- This allows a data source to be used by multiple projects
CREATE TABLE IF NOT EXISTS project_data_sources (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  data_source_id UUID NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(project_id, data_source_id)
);

CREATE INDEX IF NOT EXISTS idx_project_data_sources_project ON project_data_sources(project_id);
CREATE INDEX IF NOT EXISTS idx_project_data_sources_data_source ON project_data_sources(data_source_id);

