/**
 * Chat Service
 * 
 * Handles loading chat history for generation context
 */

import { supabase } from '../../db/client';
import { logger } from '../../lib/logger';

const log = logger.child({ scope: 'chat-service' });

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Get recent chat messages for context
 */
export async function getChatHistory(
  projectId: string,
  limit: number = 10
): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('role, content')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    log.error({ err: error, projectId }, 'Failed to load chat history');
    return [];
  }

  // Reverse to get chronological order
  return (data || [])
    .reverse()
    .map((m) => ({
      role: String(m.role) as 'user' | 'assistant',
      content: String(m.content),
    }));
}

/**
 * Save a chat message
 */
export async function saveChatMessage(params: {
  projectId: string;
  role: 'user' | 'assistant';
  content: string;
  status?: 'sending' | 'generating' | 'completed' | 'failed' | 'pending';
}): Promise<string> {
  const { data, error } = await supabase
    .from('chat_messages')
    .insert({
      project_id: params.projectId,
      role: params.role,
      content: params.content,
      status: params.status || 'completed',
    })
    .select('id')
    .single();

  if (error) {
    throw new Error(`Failed to save chat message: ${error.message}`);
  }

  return data.id;
}

/**
 * Update a chat message
 */
export async function updateChatMessage(
  messageId: string,
  updates: { content?: string; status?: string }
): Promise<void> {
  const { error } = await supabase
    .from('chat_messages')
    .update(updates)
    .eq('id', messageId);

  if (error) {
    throw new Error(`Failed to update chat message: ${error.message}`);
  }
}

