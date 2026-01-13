/**
 * Chat Summary Builder
 * 
 * Builds a summary of recent chat history.
 */

import type { AgentContext } from '../../types';

const MAX_MESSAGES = 5;
const MAX_CONTENT_LENGTH = 200;

/**
 * Build chat history summary
 */
export function buildChatHistorySummary(context: AgentContext): string {
  if (!context.chatHistory?.length) {
    return 'No previous conversation.';
  }
  
  const recentHistory = context.chatHistory.slice(-MAX_MESSAGES);
  
  return recentHistory
    .map(formatMessage)
    .join('\n');
}

/**
 * Format a single chat message
 */
function formatMessage(message: { role: string; content: string }): string {
  const truncatedContent = message.content.length > MAX_CONTENT_LENGTH
    ? `${message.content.slice(0, MAX_CONTENT_LENGTH)}...`
    : message.content;
    
  return `${message.role.toUpperCase()}: ${truncatedContent}`;
}
