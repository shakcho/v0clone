/**
 * Preflight Handler
 * 
 * Handles preflight validation decisions and execution.
 */

import type { DataSource, GeneratedCode } from '../../../types';
import type { AgentContext, IntentClassification, AgentEventCallback } from '../types';
import type { PreflightSkipDecision } from './types';
import { runPreflight, buildResolvedDataSources, type PreflightResult } from '../../validation';
import { isRetryRequest } from './retry-detector';
import { categorizeDataSources, describeNonRestTypes } from './data-source-utils';
import { emit, log } from './event-emitter';

/**
 * Result of running preflight (if needed)
 */
export interface PreflightHandlerResult {
  preflightResult: PreflightResult | null;
  resolvedDataSources: DataSource[];
}

/**
 * Determine if preflight validation should be skipped
 */
export function shouldSkipPreflight(
  intent: IntentClassification,
  dataSources: DataSource[],
  prompt: string,
  chatHistory?: { role: 'user' | 'assistant'; content: string }[],
  existingCode?: GeneratedCode
): PreflightSkipDecision {
  // No data sources = no preflight needed
  if (dataSources.length === 0) {
    return { skip: true, reason: 'No data sources configured' };
  }
  
  // Only create and update need preflight
  if (intent.intent !== 'create' && intent.intent !== 'update') {
    return handleNonCreateUpdateIntent(intent, prompt, chatHistory, existingCode);
  }
  
  // Check data source types
  return checkDataSourceTypes(dataSources);
}

/**
 * Handle skip decision for non-create/update intents
 */
function handleNonCreateUpdateIntent(
  intent: IntentClassification,
  prompt: string,
  chatHistory?: { role: 'user' | 'assistant'; content: string }[],
  existingCode?: GeneratedCode
): PreflightSkipDecision {
  if (intent.intent === 'fix') {
    const isRetry = isRetryRequest(prompt, chatHistory);
    if (isRetry && existingCode?.files?.length) {
      return { skip: true, reason: 'Retry operation - reusing previous configuration' };
    }
  }
  
  return { skip: true, reason: `Intent is "${intent.intent}" - preflight not required` };
}

/**
 * Check if we need preflight based on data source types
 */
function checkDataSourceTypes(dataSources: DataSource[]): PreflightSkipDecision {
  const categories = categorizeDataSources(dataSources);
  
  // If NO REST APIs, skip preflight entirely
  if (categories.rest.length === 0) {
    const typesDescription = describeNonRestTypes(categories);
    return { 
      skip: true, 
      reason: `No REST APIs to validate (${typesDescription} data sources don't require preflight)` 
    };
  }
  
  // REST APIs present - need preflight
  return { skip: false, reason: '' };
}

/**
 * Run preflight validation if needed
 */
export async function runPreflightIfNeeded(
  context: AgentContext,
  intent: IntentClassification,
  dataSources: DataSource[],
  parameterValues: Record<string, Record<string, string>> | undefined,
  onEvent?: AgentEventCallback
): Promise<PreflightHandlerResult> {
  const skipDecision = shouldSkipPreflight(
    intent, 
    dataSources, 
    context.userPrompt, 
    context.chatHistory,
    context.existingCode
  );
  
  if (skipDecision.skip) {
    return handleSkippedPreflight(dataSources, parameterValues, skipDecision.reason);
  }
  
  return executePreflightValidation(dataSources, parameterValues, context.userPrompt, onEvent);
}

/**
 * Handle case when preflight is skipped
 */
function handleSkippedPreflight(
  dataSources: DataSource[],
  parameterValues: Record<string, Record<string, string>> | undefined,
  reason: string
): PreflightHandlerResult {
  log('Orchestrator', `Skipping preflight: ${reason}`);
  
  // For non-REST data sources, still apply any existing parameter values
  if (parameterValues && Object.keys(parameterValues).length > 0) {
    const resolvedDataSources = buildResolvedDataSources(dataSources, parameterValues);
    return { 
      preflightResult: {
        canProceed: true,
        apiTests: [],
        resolvedParameters: parameterValues,
      }, 
      resolvedDataSources 
    };
  }
  
  return { preflightResult: null, resolvedDataSources: dataSources };
}

/**
 * Execute the actual preflight validation
 */
async function executePreflightValidation(
  dataSources: DataSource[],
  parameterValues: Record<string, Record<string, string>> | undefined,
  userPrompt: string,
  onEvent?: AgentEventCallback
): Promise<PreflightHandlerResult> {
  const restDataSources = dataSources.filter(ds => ds.type === 'rest');
  const nonRestDataSources = dataSources.filter(ds => ds.type !== 'rest');
  
  log('Orchestrator', `Running preflight for ${restDataSources.length} REST API(s), passing through ${nonRestDataSources.length} other data source(s)`);
  
  emit(onEvent, { type: 'agent_start', agent: 'PreflightAgent' });
  
  const preflightResult = await runPreflight({
    dataSources: restDataSources,
    parameterValues: parameterValues || {},
    userPrompt,
    testApiCalls: true,
  });
  
  emit(onEvent, { type: 'agent_complete', agent: 'PreflightAgent', data: { canProceed: preflightResult.canProceed } });
  
  const resolvedRestDataSources = buildResolvedDataSources(restDataSources, preflightResult.resolvedParameters);
  const resolvedDataSources = [...resolvedRestDataSources, ...nonRestDataSources];
  
  return { preflightResult, resolvedDataSources };
}

/**
 * Build endpoint analysis from preflight result
 */
export function buildEndpointAnalysis(preflightResult: PreflightResult | null) {
  if (!preflightResult?.relevantEndpoints?.length) {
    return null;
  }
  
  return {
    endpoints: preflightResult.relevantEndpoints.map(re => ({
      dataSourceId: re.dataSourceId,
      path: re.endpoint.path,
      method: re.endpoint.method,
      reason: re.reason,
      isPrimaryEndpoint: false,
      requiredParameters: [],
    })),
    summary: `${preflightResult.relevantEndpoints.length} endpoints identified`,
  };
}
