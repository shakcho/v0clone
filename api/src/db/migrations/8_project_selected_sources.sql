-- Migration: project_selected_sources
-- Created at: 2024-01-06
-- Description: Add selected_data_sources to projects for persisting user's data source selection

-- Add selected_data_sources column to projects table
-- This stores an array of data source IDs that the user has selected for this project
ALTER TABLE projects ADD COLUMN IF NOT EXISTS selected_data_sources UUID[] DEFAULT '{}';

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_projects_selected_sources ON projects USING GIN (selected_data_sources);

