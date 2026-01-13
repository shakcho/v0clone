/**
 * Intent Classification Agent
 * 
 * Analyzes the user's message to determine their intent:
 * - CREATE: Build something new from scratch
 * - UPDATE: Modify/improve existing code
 * - FIX: Fix a specific bug or error
 * - CLARIFY: Need more information
 * 
 * Includes full context:
 * - Data sources (REST APIs, Kognitos automations, databases)
 * - Existing code
 * - Chat history
 */

import type { Agent, AgentContext, IntentClassification } from '../types';
import { executeIntentClassification } from './executor';

/**
 * Intent Classification Agent
 */
export const intentAgent: Agent<string, IntentClassification> = {
  name: 'IntentClassificationAgent',
  description: 'Classifies user intent as create, update, fix, or clarify',
  
  execute(userPrompt: string, context: AgentContext): Promise<IntentClassification> {
    return executeIntentClassification(userPrompt, context);
  },
};

// Re-export for direct imports
export { executeIntentClassification } from './executor';
export { buildIntentAgentContext } from './context-builders';
export { classifyWithFallback } from './fallback-classifier';
export type { IntentAgentContext, ClassificationResult } from './types';

export default intentAgent;
