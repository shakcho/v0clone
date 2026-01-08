-- Migration: preview_sessions
-- Created at: 2024-01-01
-- Description: Add preview_sessions table for distributed preview management

-- Preview sessions table (persisted across restarts)
CREATE TABLE preview_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  generation_id UUID NOT NULL REFERENCES generations(id) ON DELETE CASCADE,
  
  -- Node identification (hostname or unique node ID)
  node_id VARCHAR(255) NOT NULL,
  
  -- Port and status
  port INTEGER NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'starting' CHECK (status IN ('starting', 'running', 'stopped', 'error')),
  url VARCHAR(500),
  
  -- Process tracking
  pid INTEGER, -- OS process ID for cleanup
  
  -- Timestamps for lifecycle management
  started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  last_accessed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  stopped_at TIMESTAMP WITH TIME ZONE,
  
  -- Error tracking
  error_type VARCHAR(50),
  error_message TEXT,
  error_file VARCHAR(500),
  error_line INTEGER,
  
  -- Constraints
  UNIQUE(generation_id, node_id) -- One session per generation per node
);

-- Indexes for efficient querying
CREATE INDEX idx_preview_sessions_node_id ON preview_sessions(node_id);
CREATE INDEX idx_preview_sessions_status ON preview_sessions(status);
CREATE INDEX idx_preview_sessions_port ON preview_sessions(node_id, port);
CREATE INDEX idx_preview_sessions_last_accessed ON preview_sessions(last_accessed_at);

-- Trigger to update last_accessed_at
CREATE OR REPLACE FUNCTION update_preview_session_accessed()
RETURNS TRIGGER AS $$
BEGIN
  NEW.last_accessed_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER preview_sessions_accessed
  BEFORE UPDATE ON preview_sessions
  FOR EACH ROW
  EXECUTE FUNCTION update_preview_session_accessed();

