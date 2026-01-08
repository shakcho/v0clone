-- Rollback: add_rls_policies
-- Description: Remove Row Level Security policies

-- Drop policies
DROP POLICY IF EXISTS "Allow all access to projects" ON projects;
DROP POLICY IF EXISTS "Allow all access to data_sources" ON data_sources;
DROP POLICY IF EXISTS "Allow all access to generations" ON generations;
DROP POLICY IF EXISTS "Allow all access to deployments" ON deployments;

-- Disable Row Level Security
ALTER TABLE projects DISABLE ROW LEVEL SECURITY;
ALTER TABLE data_sources DISABLE ROW LEVEL SECURITY;
ALTER TABLE generations DISABLE ROW LEVEL SECURITY;
ALTER TABLE deployments DISABLE ROW LEVEL SECURITY;

