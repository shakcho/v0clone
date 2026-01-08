-- Migration: agent_logs
-- Created at: 2024-01-07
-- Description: Add agent_logs table for storing all agent communications and debugging

-- Agent logs table
CREATE TABLE agent_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  generation_id UUID REFERENCES generations(id) ON DELETE CASCADE,
  
  -- Log metadata
  log_type VARCHAR(50) NOT NULL CHECK (log_type IN (
    'agent_start',
    'agent_complete',
    'agent_error',
    'agent_thinking',
    'plan_ready',
    'file_start',
    'file_complete',
    'prompt',
    'response',
    'event',
    'interrupt',
    'done'
  )),
  
  -- Agent identification
  agent_name VARCHAR(100),
  
  -- Content
  content TEXT,
  
  -- Structured data (prompts, responses, errors, etc.)
  data JSONB DEFAULT '{}',
  
  -- Timing
  duration_ms INTEGER,
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for efficient querying
CREATE INDEX idx_agent_logs_project_id ON agent_logs(project_id);
CREATE INDEX idx_agent_logs_generation_id ON agent_logs(generation_id);
CREATE INDEX idx_agent_logs_created_at ON agent_logs(project_id, created_at);
CREATE INDEX idx_agent_logs_type ON agent_logs(log_type);
CREATE INDEX idx_agent_logs_agent ON agent_logs(agent_name);

-- Comment for documentation
COMMENT ON TABLE agent_logs IS 'Stores all agent communications for traceability and debugging';

