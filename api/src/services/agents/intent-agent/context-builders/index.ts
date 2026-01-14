/**
 * Context Builders
 * 
 * Builds context summaries for the intent classification agent.
 */

import type { AgentContext } from '../../types';
import type { IntentAgentContext } from '../types';
import { buildExistingCodeSummary } from './code-summary';
import { buildChatHistorySummary } from './chat-summary';
import { buildDataSourcesSummary } from './data-source-summarizers';

/**
 * Build all context summaries for intent classification
 */
export function buildIntentAgentContext(context: AgentContext): IntentAgentContext {
  return {
    dataSourcesSummary: buildDataSourcesSummary(context.dataSources || []),
    existingCodeSummary: buildExistingCodeSummary(context),
    chatHistorySummary: buildChatHistorySummary(context),
    // Include raw files for code search tools
    existingFiles: context.existingCode?.files?.map(f => ({ path: f.path, content: f.content })),
  };
}

// Export individual builders for testing and direct use
export { buildExistingCodeSummary } from './code-summary';
export { buildChatHistorySummary } from './chat-summary';
export { buildDataSourcesSummary } from './data-source-summarizers';
