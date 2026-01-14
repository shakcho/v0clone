/**
 * Intent Agent Types
 * 
 * Types specific to the intent classification agent.
 */

import type { AgentContext, IntentClassification } from '../types';

/**
 * Result of building context for intent classification
 */
export interface IntentAgentContext {
  dataSourcesSummary: string;
  existingCodeSummary: string;
  chatHistorySummary: string;
  /** Raw existing files for code search tools */
  existingFiles?: Array<{ path: string; content: string }>;
}

/**
 * Result of LLM classification attempt
 */
export type ClassificationResult = 
  | { success: true; classification: IntentClassification }
  | { success: false; error: string };

/**
 * Options for the intent classifier
 */
export interface ClassifyOptions {
  userPrompt: string;
  context: IntentAgentContext;
}

/**
 * Re-export common types for convenience
 */
export type { AgentContext, IntentClassification };
