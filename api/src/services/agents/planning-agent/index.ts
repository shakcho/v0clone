/**
 * Planning Agent
 * 
 * Determines which files need to be created, updated, or deleted
 * based on the user's request and current codebase state.
 */

// Main exports
export { runPlanningAgent } from './executor';
export { applyPlanningFallbacks } from './fallbacks';

// Types
export type { 
  PlanningAgentOptions, 
  ExistingFileInfo, 
  DataSourceInfo 
} from './types';

// Fallback exports for testing
export { 
  dependencyFixFallback,
  radixImportFallback,
  moduleErrorFallback,
  emptyFixFallback,
} from './fallbacks';
