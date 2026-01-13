/**
 * Planning Fallbacks
 * 
 * Fallback handlers for edge cases where planning returns incomplete results.
 * Uses the chain of responsibility pattern - each handler checks if it applies.
 */

import type { AgentContext, IntentClassification, PlanningResult } from '../../types';
import type { FallbackHandler, FallbackContext } from './types';
import { dependencyFixFallback } from './dependency-fix-fallback';
import { radixImportFallback } from './radix-import-fallback';
import { moduleErrorFallback } from './module-error-fallback';
import { emptyFixFallback } from './empty-fix-fallback';

/**
 * Ordered list of fallback handlers
 * They are tried in order - first match wins
 */
const fallbackHandlers: FallbackHandler[] = [
  dependencyFixFallback,
  radixImportFallback,
  moduleErrorFallback,
  emptyFixFallback,
];

/**
 * Apply fallback fixes for edge cases where planning returns no files
 */
export function applyPlanningFallbacks(
  plan: PlanningResult,
  intent: IntentClassification,
  context: AgentContext,
  userPrompt: string
): PlanningResult {
  const fallbackContext: FallbackContext = {
    plan,
    intent,
    context,
    userPrompt,
  };
  
  // Try each fallback handler in order
  for (const handler of fallbackHandlers) {
    if (handler.shouldApply(fallbackContext)) {
      const updatedPlan = handler.apply(fallbackContext);
      // Update context for next handler
      fallbackContext.plan = updatedPlan;
      // For some handlers, we should stop after applying
      if (updatedPlan.files.length > 0) {
        return updatedPlan;
      }
    }
  }
  
  return fallbackContext.plan;
}

// Export types and handlers for testing
export type { FallbackHandler, FallbackContext } from './types';
export { dependencyFixFallback } from './dependency-fix-fallback';
export { radixImportFallback } from './radix-import-fallback';
export { moduleErrorFallback } from './module-error-fallback';
export { emptyFixFallback } from './empty-fix-fallback';
export { 
  normalizeFilePath, 
  findMatchingFileInContext, 
  getTargetFilePath,
  extractFileFromError 
} from './path-utils';