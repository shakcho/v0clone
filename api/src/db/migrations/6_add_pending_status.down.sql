-- Rollback: add_pending_status
-- Revert the status check constraint to original

-- Drop the updated constraint
ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_status_check;

-- Restore the original constraint without 'pending'
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_status_check 
  CHECK (status IN ('sending', 'generating', 'completed', 'failed'));

