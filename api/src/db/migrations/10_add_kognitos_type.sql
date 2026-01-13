-- Migration: add_kognitos_type
-- Created at: 2025-01-07T00:00:00.000Z
-- Description: Add 'kognitos' as an allowed data source type

-- Drop the existing constraint
ALTER TABLE data_sources 
  DROP CONSTRAINT IF EXISTS data_sources_type_check;

-- Add the new constraint with 'kognitos' included
ALTER TABLE data_sources 
  ADD CONSTRAINT data_sources_type_check 
  CHECK (type IN ('rest', 'graphql', 'postgresql', 'kognitos'));

