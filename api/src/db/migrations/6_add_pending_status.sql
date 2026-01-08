-- Migration: add_pending_status
-- Created at: 2024-01-06
-- Description: Add 'pending' to the status check constraint for chat_messages

-- Drop the existing constraint
ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_status_check;

-- Add the updated constraint with 'pending'
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_status_check 
  CHECK (status IN ('sending', 'generating', 'completed', 'failed', 'pending'));

