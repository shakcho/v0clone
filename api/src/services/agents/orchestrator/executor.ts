/**
 * Orchestrator Executor
 * 
 * Main execution logic for the agent orchestrator.
 * Coordinates intent classification, preflight, planning, and code generation.
 */

import type { AgentContext } from '../types';
import type { CategorizedDataSources, OrchestratorOptions, OrchestratorResult } from './types';
import { intentAgent } from '../intent-agent/index';
import { runPlanningAgent, applyPlanningFallbacks } from '../planning-agent/index';
import { generateFiles } from '../file-generation-agent/index';
import { setLogContext, emit, log } from './event-emitter';
import { isRetryRequest } from './retry-detector';
import { categorizeDataSources, logDataSourceCategories } from './data-source-utils';
import { runPreflightIfNeeded, buildEndpointAnalysis } from './preflight-handler';
import { handleClarification } from './clarification-handler';
import { mergeWithExistingCode, buildGeneratedCode } from './code-merger';
import { logger } from '../../../lib/logger';
import { generateDataSourcePrompt } from '../../connectors';

// Create orchestrator logger
const orchestratorLog = logger.child({ scope: 'orchestrator' });

/**
 * Execute the orchestration pipeline
 */
export async function executeOrchestration(options: OrchestratorOptions): Promise<OrchestratorResult> {
  const context = initializeOrchestration(options);
  
  try {
    return await runOrchestrationPipeline(options, context);
  } catch (error) {
    return handleOrchestrationError(error, options.onEvent);
  }
}

/**
 * Initialize orchestration context and logging
 */
function initializeOrchestration(options: OrchestratorOptions): AgentContext {
  const { 
    projectId, 
    prompt, 
    dataSources, 
    existingCode, 
    chatHistory, 
    parameterValues, 
    debug 
  } = options;
  
  const dsCategories = categorizeDataSources(dataSources);
  const isRetry = isRetryRequest(prompt, chatHistory);
  
  logOrchestrationStart(options, dsCategories, isRetry);
  
  setLogContext({
    projectId,
    generationId: options.generationId,
  });
  
  return {
    userPrompt: prompt,
    projectId,
    dataSources,
    resolvedParameters: parameterValues,
    existingCode,
    chatHistory,
    debug,
    isRetry,
  };
}

/**
 * Log orchestration start information
 */
function logOrchestrationStart(
  options: OrchestratorOptions,
  dsCategories: CategorizedDataSources,
  isRetry: boolean
): void {
  orchestratorLog.info({
    projectId: options.projectId,
    generationId: options.generationId,
    promptPreview: options.prompt.slice(0, 100),
    promptLength: options.prompt.length,
    isRetry,
    dataSources: {
      rest: dsCategories.rest.length,
      graphql: dsCategories.graphql.length,
      postgresql: dsCategories.postgresql.length,
      kognitos: dsCategories.kognitos.length,
    },
    existingFiles: options.existingCode?.files?.length || 0,
    chatHistoryLength: options.chatHistory?.length || 0,
  }, 'ORCHESTRATOR START');
  
  logDataSourceCategories(dsCategories);
}

/**
 * Run the main orchestration pipeline
 */
async function runOrchestrationPipeline(
  options: OrchestratorOptions,
  context: AgentContext
): Promise<OrchestratorResult> {
  const { dataSources, existingCode, parameterValues, onEvent, onFileGenerated, partialProgress } = options;
  
  // Step 1: Intent Classification
  const intent = await classifyIntent(context, onEvent);
  
  if (intent.intent === 'clarify') {
    return handleClarification(intent, onEvent);
  }
  
  // Step 2: Preflight Validation
  const { preflightResult, resolvedDataSources } = await runPreflightIfNeeded(
    context,
    intent,
    dataSources,
    parameterValues,
    onEvent
  );
  
  if (preflightResult && !preflightResult.canProceed && preflightResult.interrupt) {
    return buildInterruptResult(intent, preflightResult);
  }
  
  // Update context with resolved data sources
  context.dataSources = resolvedDataSources;
  if (preflightResult) {
    context.resolvedParameters = preflightResult.resolvedParameters;
  }
  
  // Step 3: Planning
  const plan = await runPlanning(context, intent, preflightResult, onEvent);
  
  // Step 4: Generate data source prompt for file generation
  const dataSourcePrompt = generateDataSourcePrompt(context.dataSources);
  if (dataSourcePrompt) {
    log('Orchestrator', `Generated data source prompt (${dataSourcePrompt.length} chars) for ${context.dataSources.length} data source(s)`);
  }
  
  // Step 5: Code Generation
  const generatedFiles = await generateFiles(
    context,
    plan.files,
    onEvent,
    onFileGenerated,
    partialProgress?.generatedFiles,
    dataSourcePrompt
  );
  
  
  // Check if all file generations failed - this should be an error, not success
  if (plan.files.length > 0 && generatedFiles.length === 0) {
    orchestratorLog.error({ plannedFiles: plan.files.length }, 'All file generations failed');
    emit(onEvent, { type: 'agent_error', data: { error: 'All file generations failed' } });
    
    return {
      success: false,
      intent,
      error: 'All file generations failed. Please try again.',
    };
  }
  
  // Step 6: Merge with existing code
  const finalFiles = mergeWithExistingCode(intent, existingCode, generatedFiles);
  
  log('Orchestrator', `Merged ${generatedFiles.length} new/updated files with ${finalFiles.length - generatedFiles.length} existing files`);
  
  // Complete
  return buildSuccessResult(
    intent,
    finalFiles,
    existingCode,
    plan.dependencies || [],
    plan.devDependencies || [],
    generatedFiles.length,
    onEvent
  );
}

/**
 * Classify user intent
 */
async function classifyIntent(
  context: AgentContext,
  onEvent: OrchestratorOptions['onEvent']
) {
  emit(onEvent, { type: 'agent_start', agent: 'IntentClassificationAgent' });
  
  const intent = await intentAgent.execute(context.userPrompt, context);
  
  emit(onEvent, { type: 'agent_complete', agent: 'IntentClassificationAgent', data: intent });
  
  return intent;
}

/**
 * Run the planning agent
 */
async function runPlanning(
  context: AgentContext,
  intent: ReturnType<typeof intentAgent.execute> extends Promise<infer T> ? T : never,
  preflightResult: Parameters<typeof buildEndpointAnalysis>[0],
  onEvent: OrchestratorOptions['onEvent']
) {
  emit(onEvent, { type: 'agent_start', agent: 'PlanningAgent' });
  
  const endpointAnalysis = buildEndpointAnalysis(preflightResult);
  
  let plan = await runPlanningAgent({
    context,
    intent,
    endpointAnalysis,
    onEvent,
  });
  
  plan = applyPlanningFallbacks(plan, intent, context, context.userPrompt);
  
  log('Orchestrator', `Plan result: ${plan.files.length} files, ${plan.dependencies?.length || 0} dependencies`);
  if (plan.dependencies?.length) {
    log('Orchestrator', `Dependencies to add: ${plan.dependencies.join(', ')}`);
  }
  
  emit(onEvent, { type: 'agent_complete', agent: 'PlanningAgent', data: plan });
  
  return plan;
}

/**
 * Build interrupt result when preflight fails
 */
function buildInterruptResult(
  intent: Awaited<ReturnType<typeof intentAgent.execute>>,
  preflightResult: NonNullable<Awaited<ReturnType<typeof runPreflightIfNeeded>>['preflightResult']>
): OrchestratorResult {
  return {
    success: false,
    intent,
    interrupt: {
      type: preflightResult.interrupt!.type,
      message: preflightResult.interrupt!.message,
      questions: preflightResult.interrupt!.questions,
    },
  };
}

/**
 * Build success result
 */
function buildSuccessResult(
  intent: Awaited<ReturnType<typeof intentAgent.execute>>,
  finalFiles: ReturnType<typeof mergeWithExistingCode>,
  existingCode: OrchestratorOptions['existingCode'],
  dependencies: string[],
  devDependencies: string[],
  generatedFilesCount: number,
  onEvent: OrchestratorOptions['onEvent']
): OrchestratorResult {
  const generatedCode = buildGeneratedCode(finalFiles, existingCode, dependencies, devDependencies);
  
  orchestratorLog.info({
    intent: intent.intent,
    filesGenerated: generatedFilesCount,
    totalFiles: finalFiles.length,
  }, 'ORCHESTRATOR COMPLETE');
  
  emit(onEvent, { type: 'done', data: { filesGenerated: generatedFilesCount, totalFiles: finalFiles.length } });
  
  return {
    success: true,
    intent,
    generatedCode,
  };
}

/**
 * Handle orchestration errors
 */
function handleOrchestrationError(
  error: unknown,
  onEvent: OrchestratorOptions['onEvent']
): OrchestratorResult {
  const errorMsg = error instanceof Error ? error.message : 'Unknown error';
  orchestratorLog.error({ err: error }, 'Orchestration error');
  emit(onEvent, { type: 'agent_error', data: { error: errorMsg } });
  
  return {
    success: false,
    intent: { intent: 'create', confidence: 0, reasoning: 'Error occurred' },
    error: errorMsg,
  };
}
