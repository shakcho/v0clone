-- Migration: generation_metadata
-- Created at: 2024-01-06
-- Description: Add metadata column to generations for storing plan, progress, etc.

-- Add metadata column to generations table
ALTER TABLE generations ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}';

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_generations_metadata ON generations USING GIN (metadata);

