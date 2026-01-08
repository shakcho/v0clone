-- Revert Migration: preview_sessions
DROP TRIGGER IF EXISTS preview_sessions_accessed ON preview_sessions;
DROP FUNCTION IF EXISTS update_preview_session_accessed;
DROP TABLE IF EXISTS preview_sessions;

