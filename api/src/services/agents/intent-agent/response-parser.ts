/**
 * Intent Agent Response Parser
 * 
 * Parses LLM responses into IntentClassification objects.
 */

import type { IntentClassification } from '../types';
import type { ClassificationResult } from './types';

/**
 * Parse the LLM response text into an IntentClassification
 */
export function parseClassificationResponse(responseText: string): ClassificationResult {
  const text = responseText.trim();
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  
  if (!jsonMatch) {
    return {
      success: false,
      error: 'Failed to find JSON in response',
    };
  }
  
  try {
    const classification = JSON.parse(jsonMatch[0]) as IntentClassification;
    return {
      success: true,
      classification,
    };
  } catch (error) {
    return {
      success: false,
      error: `Failed to parse JSON: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
}

/**
 * Create a default classification when parsing fails
 */
export function createDefaultClassification(reason: string): IntentClassification {
  return {
    intent: 'create',
    confidence: 0.5,
    reasoning: reason,
  };
}
