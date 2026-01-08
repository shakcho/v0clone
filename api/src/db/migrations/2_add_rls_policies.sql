-- Migration: add_rls_policies
-- Description: Add Row Level Security policies for Supabase

-- Enable Row Level Security on all tables
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE deployments ENABLE ROW LEVEL SECURITY;

-- Temporary policies allowing all access (will be updated when auth is added)
-- These policies allow the service role and anon key to access all data

CREATE POLICY "Allow all access to projects" 
  ON projects 
  FOR ALL 
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Allow all access to data_sources" 
  ON data_sources 
  FOR ALL 
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Allow all access to generations" 
  ON generations 
  FOR ALL 
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Allow all access to deployments" 
  ON deployments 
  FOR ALL 
  USING (true)
  WITH CHECK (true);

