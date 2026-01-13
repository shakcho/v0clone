/**
 * Fallback Handler Types
 */

import type { AgentContext, IntentClassification, PlanningResult } from '../../types';

/**
 * Context for fallback handlers
 */
export interface FallbackContext {
  plan: PlanningResult;
  intent: IntentClassification;
  context: AgentContext;
  userPrompt: string;
}

/**
 * Interface for fallback handlers
 */
export interface FallbackHandler {
  /** Name of the fallback handler */
  name: string;
  
  /** Check if this fallback should apply */
  shouldApply(ctx: FallbackContext): boolean;
  
  /** Apply the fallback fix */
  apply(ctx: FallbackContext): PlanningResult;
}
