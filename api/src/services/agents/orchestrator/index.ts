/**
 * Agent Orchestrator
 * 
 * Coordinates the multi-agent system for code generation.
 * 
 * Flow:
 * 1. Intent Classification → Determine create/update/fix
 * 2. Data Source Analysis → Determine if preflight is needed (REST APIs only)
 * 3. Preflight Validation → Only for REST APIs, skip for retry/Kognitos/DB
 * 4. Planning → Determine which files to create/update
 * 5. Code Generation → Generate/update the files
 * 
 * Smart Features:
 * - Skips preflight for non-REST data sources (Kognitos, PostgreSQL)
 * - Skips preflight for retry/fix operations with same data sources
 * - Reuses resolved parameters from previous generations
 */

import type { OrchestratorOptions, OrchestratorResult } from './types';
import { executeOrchestration } from './executor';

/**
 * Main orchestration function
 */
export async function orchestrate(options: OrchestratorOptions): Promise<OrchestratorResult> {
  return executeOrchestration(options);
}

// Export types
export type { OrchestratorOptions, OrchestratorResult } from './types';

// Export utilities for testing and direct use
export { isRetryRequest } from './retry-detector';
export { categorizeDataSources } from './data-source-utils';
export { shouldSkipPreflight, buildEndpointAnalysis } from './preflight-handler';
export { handleClarification } from './clarification-handler';
export { mergeWithExistingCode, buildGeneratedCode } from './code-merger';

export default orchestrate;
