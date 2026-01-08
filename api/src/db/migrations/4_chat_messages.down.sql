-- Rollback: chat_messages
-- Description: Remove chat messages table

DROP TRIGGER IF EXISTS chat_messages_updated_at ON chat_messages;
DROP FUNCTION IF EXISTS update_chat_messages_updated_at();
DROP TABLE IF EXISTS chat_messages;

