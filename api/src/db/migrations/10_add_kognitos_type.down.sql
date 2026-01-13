-- Rollback: add_kognitos_type
-- Remove 'kognitos' from allowed data source types

-- Note: This will fail if there are any kognitos data sources in the database
-- You must delete them first before running this rollback

ALTER TABLE data_sources 
  DROP CONSTRAINT IF EXISTS data_sources_type_check;

ALTER TABLE data_sources 
  ADD CONSTRAINT data_sources_type_check 
  CHECK (type IN ('rest', 'graphql', 'postgresql'));

