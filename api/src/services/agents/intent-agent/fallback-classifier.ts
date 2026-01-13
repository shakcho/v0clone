/**
 * Fallback Classifier
 * 
 * Heuristic-based intent classification when LLM fails.
 * Uses keyword matching and context analysis.
 */

import type { AgentContext, IntentClassification } from '../types';

/**
 * Keywords that indicate each intent type
 */
const INTENT_KEYWORDS = {
  retry: ['retry', 'try again', 'redo', 'do it again', 'regenerate', 'one more time', 'again'],
  fix: ['fix', 'error', 'bug', 'broken', 'not working', 'crash'],
  update: ['add', 'change', 'update', 'also', 'modify', 'improve'],
} as const;

/**
 * Classify intent using heuristics when LLM fails
 */
export function classifyWithFallback(
  userPrompt: string, 
  context: AgentContext
): IntentClassification {
  const hasExistingCode = (context.existingCode?.files?.length ?? 0) > 0;
  const promptLower = userPrompt.toLowerCase().trim();
  
  // Check for retry patterns first (highest priority)
  if (isRetryRequest(promptLower, hasExistingCode)) {
    return {
      intent: 'fix',
      confidence: 0.9,
      reasoning: 'Retry request detected with existing code - treating as fix',
    };
  }
  
  // Check for fix keywords
  if (hasKeywords(promptLower, INTENT_KEYWORDS.fix)) {
    return {
      intent: 'fix',
      confidence: 0.6,
      reasoning: 'Keyword-based fallback: fix keywords detected',
    };
  }
  
  // Check for update keywords (only if existing code)
  if (hasExistingCode && hasKeywords(promptLower, INTENT_KEYWORDS.update)) {
    return {
      intent: 'update',
      confidence: 0.6,
      reasoning: 'Keyword-based fallback: update keywords with existing code',
    };
  }
  
  // Default to create
  return {
    intent: 'create',
    confidence: 0.5,
    reasoning: 'Default fallback: no specific intent detected',
  };
}

/**
 * Check if the prompt is a retry request
 */
function isRetryRequest(promptLower: string, hasExistingCode: boolean): boolean {
  if (!hasExistingCode) return false;
  
  return INTENT_KEYWORDS.retry.some(
    pattern => promptLower.includes(pattern) || promptLower === pattern
  );
}

/**
 * Check if prompt contains any of the given keywords
 */
function hasKeywords(promptLower: string, keywords: readonly string[]): boolean {
  return keywords.some(keyword => promptLower.includes(keyword));
}
